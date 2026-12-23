'use strict';
// The allergy reader. Turns the free Notes text of a roster row into the short
// tokens a name tag prints as warning signs (NUTS, SHELLFISH, BEES ...).
//
// Needs only the net (allergy-net.js), so a test can load it alone. eligibility.js re-exports
// the names the rest of the app uses; for a roster row that is allergiesFor(record).
//
// WHERE THE TEXT COMES FROM. The TwoTimTwo export has NO allergy column
// (docs/TWOTIMTWO.md 3.1): Notes is free text, and a parent can write anything
// in it, including things that are private (a diagnosis, a custody matter, a
// parent's name). The tag is worn in public. So:
//
//   NOTHING THE PARENT WROTE EVER LEAVES THIS FILE except as one of the fixed
//   tokens in VOCAB below. A token is picked by matching, never by copying.
//   When the note clearly says "allergy" but names something this file does not
//   know, the token is the bare 'ALLERGY' and none of the note's words print.
//
// THE BIAS. A false alarm costs one extra sign on a tag; a missed allergy is a
// safety incident. When two readings are possible the flagging one wins.
//
// HOW A NOTE IS READ (the five steps are the five parts of the code below)
//   1. tidy()        one spelling for everything: "can't" -> "cannot", "NKDA" ->
//                    "none", "bannana" -> "banana", "1) milk" -> its own line.
//   2. splitPieces() cuts the note into small pieces at commas, full stops, new
//                    lines, "and", "but", "except" ... and remembers which it was.
//   3. describe()    decides, for one piece alone, which allergens it names and
//                    what KIND of statement it is (the STANCE list below).
//                    Its neighbours may correct it: settleSpeakers(), shareEndings(),
//                    readAnswers(), lookAround().
//   4. read()        walks the pieces in order, so that a plain "eggs" takes its
//                    meaning from what came before it: a list of allergies, a
//                    list of things he likes, or a list of what Grandpa has.
//   5. lookAgain()   the net, allergy-net.js. Steps 1 to 4 know many wordings and parents
//                    know more, so before a food goes without a sign a second, much
//                    simpler look asks whether the note is plainly quiet. If not, it
//                    prints. A real allergy that prints nothing is fixed THERE, with a
//                    word, before a new rule is thought of here.
//
// WHOSE ALLERGY IT IS. The tag's child's, unless the note SAYS that it is somebody
// else's: "Mom IS allergic to cats", "HIS brother's milk allergy", "Mom: eggs, he does
// not". A name in front ("Mom: no nuts", "Per dad no dairy", "Grandma - allergic to
// eggs") is who says it or who to call, and never ends or cancels the note. Neither does a
// grown-up who asks, worries or manages ("Mom has concerns about eggs", isTheirOwn()). And
// somebody else's allergy is the child's too when the note goes on "... and Ella is too",
// "so does he", "he might be", or asks us to keep the food away (whoHasItToo()).

const makeNet = require('./allergy-net');

// == The vocabulary ==========================================================
// token, the word a tag prints under its sign, and up to three word lists.
// Write the words in small letters; plurals and close misspellings are handled.
//   alone   counts with no allergy wording near it (nobody mentions sesame or
//           penicillin in a roster note for fun)
//   cued    counts when the piece says allergy, reaction or "keep it away", or
//           when it stands by itself in the note. "Has a dog" must not flag.
//   listed  counts only right after a clear allergy or reaction word
//   helper  (unlisted medicines only) like cued, but quiet under "Medications:"
// The order here is the order tags print them: the old five first, as before.
const VOCAB = [
  { token: 'NUTS', word: 'Nuts',
    alone: 'nut, peanut, cashue, pea nut, tree nut, treenut, ground nut, groundnut, pnut, pn, pb, pbj, peanut butter, peanutbutter, cashew, almond, almond butter, almond extract, almond flour, walnut, pecan, pistachio, hazelnut, hazel nut, macadamia, nutella, marzipan, praline, filbert, pine nut, pinenut, brazil nut, chestnut, nut butter, cashew butter, peanut oil, nutz, nust, cacahuate, nuez, nueces',
    cued: 'mani, tn, snickers, butterfinger, almond joy, trail mix, reeses' },
  { token: 'DAIRY', word: 'Dairy',
    alone: 'dairy, milk, mlik, mikl, milck, lactose, lactaid, cmpa, cmpi, buttermilk, cow milk, goat milk, leche',
    cued: 'diary, cheese, cheddar, mozzarella, parmesan, cream cheese, cheddar bunny, cheese bunny, sour cream, whipped cream, whey, casein, caseinate, yogurt, yoghurt, yogourt, butter, cream, ice cream, icecream, custard, ghee, milkshake, macaroni cheese, queso, half and half, milk chocolate' },
  { token: 'GLUTEN', word: 'Gluten',
    alone: 'gluten, wheat, weat, celiac, coeliac, ciliac',
    cued: 'barley, rye, malt, flour, semolina, spelt, bread, pasta, trigo' },
  { token: 'EGG', word: 'Egg', alone: 'egg, egs, egss, eggz, egg white, egg yolk, huevo', cued: 'mayo, mayonnaise, meringue' },
  { token: 'DYE', word: 'Dye',
    alone: 'dye, red dye, food dye, food coloring, food colouring, food color, food colour, artificial color, artificial colour, artificial coloring, artificial colouring, red40, red3, yellow5, yellow6, blue1, blue2, green3, tartrazine',
    cued: 'coloring, colouring, red juice, red candy, red popsicle, red drink, red koolaid, red kool aid, red food, red icing, red frosting' },

  { token: 'FISH', word: 'Fish',
    cued: 'fish, fin fish, finfish, salmon, tuna, cod, tilapia, anchovy, sardine, halibut, trout, catfish, haddock, pollock, flounder, fish oil, fish stick, seafood, sea food, pescado' },
  { token: 'SHELLFISH', word: 'Shellfish',
    alone: 'shellfish, shell fish, shelfish, crustacean, mollusk, mollusc',
    // Plain "seafood" can mean either and prints both; a seafood boil is shellfish.
    cued: 'shrimp, prawn, lobster, crawfish, crayfish, crab, clam, oyster, scallop, mussel, squid, calamari, seafood, sea food, seafood boil, marisco, camaron, camarone' },
  { token: 'SOY', word: 'Soy', cued: 'soy, soya, soi, soybean, soy bean, soy milk, soy sauce, edamame, tofu' },
  { token: 'SESAME', word: 'Sesame', alone: 'sesame, sesame seed, sesimi, tahini' },
  { token: 'COCONUT', word: 'Coconut', cued: 'coconut, coconut milk, coconut oil' },
  { token: 'STRAWBERRY', word: 'Strawberry', cued: 'strawberry, straw berry, fresa' },
  { token: 'BERRIES', word: 'Berries', cued: 'berry, berry fruit, blueberry, raspberry, blackberry, cranberry' },
  { token: 'KIWI', word: 'Kiwi', cued: 'kiwi, kiwi fruit, kiwifruit' },
  { token: 'BANANA', word: 'Banana', cued: 'banana, banana fruit, plantain' },
  { token: 'PEACH', word: 'Peach', cued: 'peach, nectarine, apricot, plum, stone fruit, fruit with pit, pitted fruit' },
  { token: 'CITRUS', word: 'Citrus', cued: 'citrus, citrus fruit, orange, orange fruit, orange juice, oj, lemon, lemonade, lime, grapefruit, tangerine, clementine, mandarin' },
  { token: 'TOMATO', word: 'Tomato', cued: 'tomato, ketchup, salsa, marinara, tomato sauce, spaghetti sauce, pizza sauce' },
  { token: 'CORN', word: 'Corn', cued: 'corn, maize, corn syrup, cornstarch, corn starch, corn dog, corn chip, popcorn' },
  { token: 'CHOCOLATE', word: 'Chocolate', cued: 'chocolate, milk chocolate, chocolate bunny, chocolate rabbit, chocolate easter bunny, cocoa, cacao, cocoa butter' },
  { token: 'MUSTARD', word: 'Mustard', cued: 'mustard' },
  { token: 'PORK', word: 'Pork', cued: 'pork, bacon, ham, pig, sausage, pepperoni, red meat, alpha gal' },
  { token: 'BEEF', word: 'Beef', cued: 'beef, steak, burger, hamburger, red meat, alpha gal' },

  // Stings and bites.
  { token: 'BEES', word: 'Bee stings',
    alone: 'bee sting, beesting, bee venom, honey bee sting, honeybee sting',
    cued: 'bee, honey bee, honeybee, bumblebee, bumble bee, stinger, sting, stinging insect, stung, abeja' },
  { token: 'WASP', word: 'Wasps',
    alone: 'wasp sting, hornet sting, yellow jacket sting, yellowjacket sting',
    cued: 'wasp, hornet, yellow jacket, yellowjacket' },
  { token: 'BITES', word: 'Insect bites',
    cued: 'insect, insect bite, insect sting, stinging insect, bug, bug bite, mosquito, mosquito bite, spider, spider bite, tick, tick bite, ant, fire ant, ant bite, flea, flea bite, gnat, chigger, horse fly, horsefly, bed bug, bedbug',
    listed: 'bite' },

  // Things in the air and on the skin.
  { token: 'LATEX', word: 'Latex', alone: 'latex, latx, latix, laytex, latex glove, latex balloon', cued: 'rubber glove', listed: 'balloon, rubber, late x' },
  { token: 'POLLEN', word: 'Pollen', alone: 'pollen, ragweed, tree pollen', cued: 'rag weed, weed, cottonwood, oak, cedar, birch', listed: 'tree, flower' },
  { token: 'GRASS', word: 'Grass', cued: 'grass, lawn, hay', listed: 'hay ride, hayride' },
  { token: 'DUST', word: 'Dust', alone: 'dust mite, dustmite', cued: 'dust, polvo, dusty place, dusty room, dusty area, dusty air', listed: 'dusty' },
  { token: 'MOLD', word: 'Mold', cued: 'mold, mould, mildew, mold spore' },
  { token: 'CATS', word: 'Cats', cued: 'cat, kitten, kitty, feline, cat hair, cat dander, gato' },
  { token: 'DOGS', word: 'Dogs', cued: 'dog, puppy, canine, dog hair, dog dander, perro' },
  { token: 'HORSES', word: 'Horses', cued: 'horse, pony, horse hair, horse dander' },
  { token: 'PETS', word: 'Pets', cued: 'dander, pet, pet hair, pet dander, animal, animal hair, animal dander, animal fur, fur, rabbit, bunny, hamster, guinea pig, gerbil, ferret, bird, parrot' },
  { token: 'ADHESIVE', word: 'Bandages', cued: 'bandage, band aid, bandaid, bandaide, adhesive, tape, medical tape', listed: 'sticker, glue' },
  { token: 'SUNSCREEN', word: 'Sunscreen', cued: 'sunscreen, sun screen, sunblock, sun block, sun lotion, sun cream, suntan lotion' },
  { token: 'NICKEL', word: 'Nickel', cued: 'nickel, nickle', listed: 'jewelry, earring, belt buckle, metal, snap' },
  { token: 'PERFUME', word: 'Perfume', cued: 'perfume, fragrance, scent, scented, cologne, body spray, air freshener, scented lotion, scented candle' },

  // Medicines.
  { token: 'PENICILLIN', word: 'Penicillin', alone: 'penicillin, pcn, pen vk, penicilina' },
  { token: 'AMOXICILLIN', word: 'Amoxicillin', alone: 'amoxicillin, amoxycillin, amoxil, amox, amoxi, amoxicilina, augmentin' },
  { token: 'SULFA', word: 'Sulfa', alone: 'sulfa, sulpha, sulfer, sulfur, sulphur, sulpher, sulfa drug, sulfonamide, bactrim, septra' },
  { token: 'ANTIBIOTICS', word: 'Antibiotics', cued: 'antibiotic, abx' },
  { token: 'IBUPROFEN', word: 'Ibuprofen', cued: 'ibuprofen, motrin, advil, nsaid' },
  { token: 'ASPIRIN', word: 'Aspirin', cued: 'aspirin' },

  // Hay fever. "Seasonal allergies" is the one named allergy that is not a thing.
  { token: 'SEASONAL', word: 'Seasonal',
    alone: 'hay fever, hayfever, allergic rhinitis, seasonal allergy, spring allergy, summer allergy, fall allergy, autumn allergy, winter allergy',
    cued: 'seasonal', listed: 'spring, summer, fall, autumn, season' },
];

// 'ALLERGY' is last: "there is an allergy and this reader cannot tell what".
const GENERIC = 'ALLERGY';
const ALLERGY_TOKENS = Object.freeze([...VOCAB.map(v => v.token), GENERIC]);

// Common allergens that have no sign of their own. They print the bare ALLERGY.
// Anything unknown inside a list of allergies does too; this list lets a plain
// "peanuts and mango" or "no cinnamon" count without the word allergy.
const UNLISTED = {
  cued: 'mango, avocado, pineapple, papaya, melon, watermelon, cantaloupe, honeydew, grape, raisin, apple, applesauce, apple juice, pear, cherry, fig, pomegranate, passion fruit, dragon fruit, lychee, guava, fruit, garlic, onion, celery, carrot, pea, green bean, bean, lentil, chickpea, legume, hummus, lupin, lupine, potato, sweet potato, spinach, lettuce, cucumber, squash, zucchini, eggplant, bell pepper, pepper, black pepper, mushroom, broccoli, cauliflower, cabbage, beet, radish, horse radish, horseradish, asparagus, artichoke, olive, pickle, relish, vinegar, oat, oatmeal, rice, quinoa, buckwheat, millet, yeast, cinnamon, vanilla, ginger, nutmeg, clove, cumin, paprika, turmeric, curry, basil, oregano, mint, peppermint, spearmint, anise, msg, sulfite, sulphite, nitrate, nitrite, preservative, artificial sweetener, sweetener, aspartame, sucralose, splenda, stevia, xylitol, fructose, gelatin, red wine, honey, maple syrup, caffeine, chicken, turkey, lamb, venison, meat, alpha gal, poultry, gravy, hot dog, hotdog, poppy seed, sunflower seed, sunflower butter, sunflower, pumpkin seed, flax, flaxseed, chia, chia seed, sunbutter, ' +
    'tylenol, acetaminophen, codeine, morphine, naproxen, aleve, cefdinir, omnicef, cefzil, cefprozil, ceclor, cefaclor, cephalosporin, cephalexin, keflex, rocephin, ceftriaxone, azithromycin, zithromax, z pack, zpack, erythromycin, clindamycin, doxycycline, tetracycline, vancomycin, cipro, nystatin, neosporin, bacitracin, polysporin, lidocaine, novocaine, anesthesia, vaccine, flu shot, pepto bismol, pepto, melatonin, iodine, betadine, contrast dye, chlorhexidine, tegaderm, ' +
    'wool, feather, down feather, chicken feather, deet, bug spray, bug repellent, insect repellent, insect spray, poison ivy, poison oak, chlorine, bleach, detergent, laundry detergent, jellyfish, jelly fish, jellyfish sting, scorpion, cow, goat, cockroach, roach, eoe, fpies, mcas',
  helper: 'zyrtec, claritin, allegra, singulair, albuterol, benadryl, diphenhydramine, steroid, prednisone, hydrocortisone',
  listed: 'insulin, soap, lotion, shampoo, hand sanitizer, sanitizer, baby wipe, wipe, face paint, paint, glitter, slime, play dough, playdough, playdoh, makeup, carpet, smoke, sun, sunlight, cleaner, cleaning product, sand, plant, candy, sugar, spice, spicy food, salt, soda, gum, vegetable',
};

// The word printed under a sign. An unknown token (old history, a newer build)
// still gets a sensible word rather than the note's text or nothing.
const ALLERGY_WORD = Object.freeze(Object.assign(
  Object.fromEntries(VOCAB.map(v => [v.token, v.word])), { [GENERIC]: 'Allergy' }));
function isAllergyToken(token) {
  return typeof token === 'string' && Object.prototype.hasOwnProperty.call(ALLERGY_WORD, token);
}
function allergyWord(token) {
  const key = typeof token === 'string' ? token.toUpperCase() : '';
  return isAllergyToken(key) ? ALLERGY_WORD[key] : 'Allergy';
}

// Everyday phrases that hold an allergen word and are not one.
const NOT_AN_ALLERGEN = 'stomach bug, tummy bug, spelling bee, bible bee, egg carton, dye hair, dye her hair, dye his hair, peanut t shirt, peanut tshirt, peanut shirt, goe nut for, goe nut over, dairy farmer, dairy queen, cat lady, egg hunt, easter egg, easter bunny, nut about, health nut, go nut, is a nut, tough nut, drive me nut, drive him nut, drive her nut, drive us nut, tie dye, hair dye, spider man, ant man, cat scan, cat woman, chicken pox, eczema cream, skin cream, hand cream, itch cream, shaving cream, cortisone cream, steroid cream, rash cream, diaper cream, bee keeper, bee keeping, strawberry blonde, strawberry blond, shea butter, apple butter, fish tank, fish bowl, go fish, big bird, angry bird, corn hole, corn maze, pet peeve, orange shirt, orange team, orange class, duct tape, dog tag, animal cracker, stuffed animal, video tape, christmas tree, family tree, rice krispie, bee line, piggy bank, dog person, cat person, dog lover, cat lover, horse lover, animal lover, bug lover, bug catcher, horse crazy, dog crazy, like a balloon, fruit salad, fruit cup, fruit snack, summer camp, summer break, last spring, last summer, last fall, last autumn, last winter, last season, next spring, next summer, next fall, next winter';

// == Words that carry no allergen ============================================
const wordSet = (list) => new Set(list.split(/\s+/).filter(Boolean).map(singular));

// FILLER says nothing either way: "severe", "all kinds of", "food", "see list".
const FILLER = wordSet(`a an the of to in on at by for from with without all any some every each both most other others another more
  also too as well only just even mostly mainly especially esp particularly including include includes incl such like etc
  no not none yes yep y and or plus but this that these those it them its is are be his her their my our your
  known unknown new still currently current now again same usually sometimes always often really so very super extremely quite pretty
  severe severely mild mildly moderate moderately minor little serious seriously slight slightly bad badly big huge major extreme life threatening deadly deathly
  strong strongly high low definite definitely confirmed unconfirmed diagnosed suspected suspect possible possibly probable probably likely maybe perhaps potential potentially
  think thinks unsure see below above list listed following contact airborne ingestion ingested inhaled skin oral topical trace raw cooked baked fresh freshly cut fried whole
  type kind sort product item thing stuff ingredient form family based containing contains contain
  food drug med medicine medication medical environmental environment env outdoor outdoors indoor indoors
  allergy allergic allergen intolerant sensitivity sensitive anaphylactic reaction react reacts reacting issue problem trouble restriction concern
  condition health history info status epipen device please pls thanks thank note update updated add added alert warning important attention caution danger beware
  anything everything something nothing lot several few many multiple couple one two three four five six
  seed sauce juice extract powder oil spray drops flavored flavor flavoring color colored glove syndrome linked spore dander hair smell amount tiny per chart record file folder binder paperwork attached rx residue
  lol lmao yet tested puff prn mg ml mcg tab tablet pill tsp dose
  er hospital emergency hives rash swelling swell itching itchy itch welts wheezing sneezing vomiting red green yellow blue`);

// STOPPER words show that a piece is a statement about something else, not an
// item on a list: people, everyday verbs, times, places, contact details.
const STOPPER = wordSet(`he she they we i you him me us who kid child children son daughter boy girl baby twin sibling
  mom mommy mother mum dad daddy father parent brother sister cousin aunt uncle grandma grandpa grandmother grandfather
  grandparent nana papa nanny friend neighbor teacher leader babysitter classmate everyone someone nobody guardian student
  has have had having was were will would can cannot could should must may might do does did done am been being
  love loved like likes liked enjoy enjoyed play played playing hate hated dislike prefer favorite fan want wants need needs
  eat eats eating drink drinking take takes taking took give gives gave given bring bringing carry carries wear wearing go goes going went come comes
  pick picks picked picking picky pickup drop drops dropoff leave leaving live lives living own work works call called text ask check tell know knows say says said
  sit seat help helped keep stay let watch make made get gets got gone put use used using visit move moved start started
  attend attending ride riding rode swim swimming run running read reading talk speak learn learning cry sleep
  when if because while until after before during then there here where why how what which
  today tonight tomorrow yesterday monday tuesday wednesday thursday friday saturday sunday mon tue tues wed weds thu thur thurs fri sat week weekend month year day morning evening night time
  january february march april june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec christmas halloween birthday
  phone cell number address email home house school church room office bag backpack pocket purse car van bus door desk class classroom grade kindergarten preschool homeschool
  street road lane avenue drive creek academy elementary team league soccer baseball basketball football hockey dance karate gymnastics scout camp costume practice game movie photo picture release permission waiver ride paid dues
  asthma eczema adhd add autism autistic diabetic diabetes seizure epilepsy glasses hearing inhaler nurse doctor dr allergist pediatrician clinic custody court
  stepmom stepdad stepbrother stepsister
  shy quiet active friendly sweet great good kiddo nervous anxious potty calm loud busy fun funny happy tired scared afraid bashful talkative outgoing polite silly goofy chatty wild energy sweetheart bless best worker helper buddy partner behavior hugs
  wander tends hair brown shirt tshirt size medium large homeschooled runner climber
  reflux acid anemia migraine tubes infection murmur speech therapy hypoglycemic doc testing test result blood specialist appointment
  knee elbow arm leg finger foot toe head eye ear hand wrist ankle nose chin
  ok okay fine alright left right handed first last name named nickname aname visitor guest member awana sparky sparks cubbies puggles handbook uniform vest
  snack lunch dinner breakfast meal water about around normal bit bitten die died dead lost pie else myself himself herself otherwise`);
STOPPER.delete('like');   // "nuts like almonds"; liking things is LIKE_RE's work
STOPPER.delete('add');    // "update: add dogs"

// "Allergic to bedtime" is a joke; "sensitive to loud noises" is not about a sign.
const JOKES = wordSet('people bedtime homework chore morning mornings monday mondays school work math cleaning sharing losing sitting sleep nap boredom rule fun being');
const SENSORY = wordSet('noise loud sound light bright crowd change criticism correction teasing touch texture being feeling emotion yelling discipline tag clothes clothing sensory');

// Everybody a note mentions who is not the child.
const REL = '(?:moms?|mommys?|mums?|mothers?|dads?|daddys?|fathers?|parents?|brothers?|bro|sisters?|sis|siblings?|cousins?|aunts?|aunties?|uncles?|grandmas?|grandpas?|grandmothers?|grandfathers?|grandparents?|granny|nanas?|papas?|nanny|friends?|bff|bestie|neighbors?|teachers?|babysitters?|guardians?|caregivers?|classmates?|roommates?|(?:his|her) twin|wife|husband|niece|nephew|step(?:mom|dad|brother|sister)|kid at)';
// The ones who are never the contact at the door: "Beth (mom) nut allergy" may be the child's.
const OTHER_KID = '(?:brothers?|bro|sisters?|sis|siblings?|cousins?|friends?|bff|bestie|niece|nephew)';
// The grown-ups who bring him, write the note or are the number to call.
const GROWN_UP = '(?:moms?|mommys?|mums?|mothers?|dads?|daddys?|fathers?|parents?|aunts?|aunties?|uncles?|grandmas?|grandpas?|grandmothers?|grandfathers?|grandparents?|granny|nanas?|papas?|nanny|teachers?|babysitters?|neighbors?|guardians?|caregivers?|step(?:mom|dad))';

// == Step 1: tidy the text ===================================================
const MAX_CHARS = 4000;

// Ordinary words one letter away from an allergen word, never "corrected".
const REAL_WORDS = new Set('daily daisy later avid bandana bandanas salon aspiring allege alleged alleges allegedly allegro algebra algeria alley alleys'.split(' '));
// A word one letter away from one of these is taken to be it.
const SPELLING = `peanut peanuts almond almonds cashew cashews walnut walnuts pistachio pistachios hazelnut hazelnuts nutella
  dairy wheat latex pollen lactose gluten celiac shellfish shrimp lobster salmon sesame coconut coconuts strawberry strawberries blueberry blueberries raspberry raspberries
  blackberry blackberries banana bananas avocado nectarine apricot tomato tomatoes chocolate mustard yogurt cheese
  penicillin amoxicillin ibuprofen aspirin antibiotic antibiotics tylenol codeine sunscreen perfume fragrance adhesive bandage bandages mosquito mosquitoes hornet hornets
  something epinephrine intolerant intolerance sensitivity allergy allergic allergies allergen anaphylaxis anaphylactic seasonal except excepting aside avoid benadryl`.split(/\s+/);
const SPELLING_SET = new Set(SPELLING);

// How many letters differ (a swap of two neighbours counts as one), up to max.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      row.push(d);
      if (d < best) best = d;
    }
    if (best > max) return max + 1;
    before = prev; prev = row;
  }
  return prev[b.length];
}

function fixSpelling(word) {
  if (word.length < 5 || REAL_WORDS.has(word) || SPELLING_SET.has(word) || isKnownWord(word)) return word;
  for (const right of SPELLING) {
    if (right[0] !== word[0]) continue;
    // Long words, and the word allergy itself, may be two letters off.
    const allowed = right.length >= 10 || right === 'benadryl' || (right.startsWith('aller') && word.startsWith('al')) ? 2 : 1;
    if (distance(word, right, allowed) <= allowed) return right;
  }
  return word;
}

const EMOJI = [[/\u{1F95C}/gu, 'peanut'], [/\u{1F330}/gu, 'nut'], [/\u{1F95B}/gu, 'milk'], [/\u{1F95A}/gu, 'egg'], [/\u{1F33E}/gu, 'wheat'],
  [/\u{1F41D}/gu, 'bee'], [/[\u{1F990}\u{1F99E}\u{1F980}]/gu, 'shellfish'], [/\u{1F41F}/gu, 'fish'], [/\u{1F353}/gu, 'strawberry'], [/[\u{1F6AB}\u274C]/gu, 'no']];

// Each row: what a parent writes, and the one form the rest of the file knows.
const REWRITES = [
  [/[\u2018\u2019\u201B`\u00B4]/g, "'"],
  [/[\u201C\u201D"_~<>^\\]/g, ' '],
  [/[\u2013\u2014\u2212]/g, ' - '],
  [/\(? ?\b(?:y ?\/ ?n|yes ?\/ ?no|yes or no)\b ?\)?/gi, ' '],
  // short forms
  [/\bn[/.] ?a\b\.?|\bna\b/g, ' none '], [/\bnk[dfm]?a\b|\bn\.k\.(?:[dfm]\.)?a\b\.?/g, ' nkda '],
  [/\bp\. ?b\.(?= ?(?:$|[^a-z]|al+erg))/g, 'pb '], [/\beegs(?= al+erg)/g, 'eggs'],
  [/\bw\/o\b/g, 'without '], [/\bb\/c\b/g, 'because '], [/\bw\/(?=\s|[a-z])/g, 'with '],
  [/\bhas ms\b\.?(?! [a-z]+ (?:for|as))/g, 'has illness ~ '],      // multiple sclerosis, not "Ms"
  [/\beosinophilic (?:esophagitis|oesophagitis)\b/g, 'eoe'], [/\bmast cell(?: (?:activation(?: syndrome)?|disease|disorder))?\b/g, 'mcas'],
  [/\bm ?& ?m'?s?\b/g, 'chocolate candy'],
  [/\bp\/n\b/g, 'peanut'], [/\bt\/n\b/g, 'tree nut'],
  [/\bgf\b/g, 'gluten free'], [/\bdf\b/g, 'dairy free'], [/\bef\b/g, 'egg free'], [/\bnf\b/g, 'nut free'],
  [/\b(?:pb|peanut butter) ?(?:&|and|n) ?(?:j|jelly)\b/g, 'pbj'], [/\bmac ?(?:&|and|n) ?cheese\b/g, 'macaroni cheese'],
  // "Red No. 40", "red dye #40", "yellow 5" become one word
  [/\b(red|yellow|blue|green)\s*(?:dye)?\s*(?:#|no\.?|number)?\s*(40|[12356])(?![\d/:])/g, (m, c, n) => (isKnownWord(c + n) ? ` ${c}${n} ` : m)],
  // "Sister Ava (age 5) is allergic", "his brother, 7, has": the age only stands in the way
  [/([a-z]) ?[(,] ?(?:(?:age|aged) )?\d{1,2}(?: ?(?:yo|yrs?|years?|months?)(?: old)?)?[),] ?(?=(?:is|has|gets|cannot|can'?t|carries|allergic)\b)/g, '$1 '],
  // phone numbers, dates, times; then "1." "2)" numbering and bullets
  [/\(?\b(?:\d{3}\)?[-. ]*)?\d{3}[-. ]?\d{4}\b/g, ' ~ '],                    // who to call, and then the note goes on
  [/\d+(?:[/:.-]\d+)+/g, ' '],
  [/(^|[\s(,:])\(?\d{1,2}[.)](?=\s*[a-z])/g, '$1\n\u2022'],
  [/[\u2022\u25CF\u25AA\u00B7*]/g, '\n\u2022'],
  [/([:?=]) ?(y|n|yes|no|none) (?=[a-z]+(?: [a-z]+)? ?[:?=])/g, '$1 $2. '],     // "Peanut: N  Egg: Y"
  // full stops that do not end a sentence
  [/\b(?:[a-z]\.){2,}/g, ' '],
  [/\bintol\b\.?/g, 'intolerant'],
  [/\b(epi[\s-]?pen|auvi[\s-]?q) jr\b/g, '$1'],                               // "EpiPen Jr. No other allergies"
  [/\b(dr|mr|mrs|ms|st|jr|etc|vs|esp|incl|approx)\./g, '$1 '],
  // two words run together: "NutAllergy", "dairyfree", "NoNuts", "allergictopeanuts"
  [/\b(no)?([a-z]{3,})(al+erg(?:y|ies|ic)|free)\b/g, (m, no, what, end) => (isKnownWord(what) ? `${no ? 'no ' : ''}${what} ${end}` : m)],
  [/\bno([a-z]{3,})\b/g, (m, what) => (countsAlone(what) ? `no ${what}` : m)],
  [/\b(al+ergic)to(?=[a-z]{3})/g, '$1 to '], [/\bpea ?n uts?\b/g, 'peanut'],
  [/\b\d+ (?:[a-z]+ ){1,3}(?:street|rd|road|lane|ave|avenue|drive|blvd)\b/g, ' aname '],       // "44 Peach Tree Rd"
  // one form for every "not"
  [/\bcan ?not\b|\bcan'?t\b/g, 'cannot'], [/\bwon'?t\b/g, 'will not'], [/\bain'?t\b/g, 'is not'],
  [/\b(do|does|did|is|are|was|were|has|have|had|should|must|could|would)n'?t\b/g, '$1 not'],
  [/\b(he|she|they)'?ll (?=(?:say|tell|claim|swear|insist|ask|try|want)\b)/g, '$1 will '],
  [/\b(he|she|it|that|who)'?s\b/g, '$1 is'], [/\b(they|we|you)'re\b/g, '$1 are'], [/\b(they|we|you|i)'ve\b/g, '$1 have'], [/\bi'?m\b/g, 'i am'],
  [/\b([a-z]+)'s (?=(?:also |very |severely |super |deathly )?al+[er]*g(?!y\b|ies\b))/g, '$1 is '],
  [/\b[a-z]+'s (?=(?:dog|cat|pet|horse|rabbit|bird)s?\b(?! al))/g, 'their '],   // "the neighbor's dog"
  [/(^|[^a-z ] ?|\bsa(?:ys?|id) )(brother|sister|sibling)(?:'s|s') /g, '$1their $2s '],      // one brother's, not all the brothers
  [/'/g, ''],
  // An address: "from Almond NY". (TN is left out, it is also "tree nut".)
  [/\b(from|in|near|at|moved to) [a-z]+,? (?:ny|nj|nc|sc|tx|va|wv|fl|ga|ky|mi|mn|mo|mt|nd|nh|nm|nv|ct|ca|ia|il|ks|ri|sd|ut|vt|wa|wi|wy|az)\b/g, '$1 aname'],
  [/\bmoved (?:here |back )?from [a-z]+\b(?! (?:milk|formula|products?|to)\b)/g, 'moved from aname'],
  [/\b(al+[er]*g[a-z]*|reacts?|reactions?|sensitive|intolerant) 2 (?=[a-z])/g, '$1 to '],      // "allergic 2 cats"; "2 cats" is how many
  // a little Spanish
  [/\bno (?:puede |debe )?(?:come|comer)\b/g, 'cannot eat'], [/\bporque\b/g, 'because'],
  [/\bsin\b/g, 'no'], [/\bninguna? (?=al+erg)/g, 'no '], [/\bconocidas?\b/g, 'known'], [/\bninguna?\b/g, 'none'],
  [/(^|[^\d.,] ?)\b(?:0|zero) (?=al+erg)/g, '$1no '], [/\b(al+erg(?:y|ies)) ?[:=-]? ?0(?= *(?:$|[.,;\n]))/g, '$1: none'],
  // every device is an "epipen"
  [/\bepi[\s-]?pens?\b|\bepi\b|\bepinephrine\b|\bauvi[\s-]?q\b|\badrenaline\b|\bsymjepi\b|\bauto[\s-]?injectors?\b|\bneffy\b/g, 'epipen'],
];

// Foods that pets and stuffed animals are named after, for "our dog is Cashew" and
// "Kiwi is her stuffed animal". Only in those words, with nothing after them, and
// never "allergic to kiwi ...". Latex, wool or fur is what a toy is made of.
const FOOD_NAME = '(?:peanuts?|cashews?|almond|walnut|pecan|pistachio|hazelnut|macadamia|chestnut|nutella|kiwi|mango|peach|peaches|plum|berry|blueberry|strawberry|cherry|banana|clementine|olive|pepper|ginger|cinnamon|nutmeg|cocoa|coconut|chocolate|butter|cheddar|honey|pickles?|bean|basil|barley|mustard|tofu|bacon)';
const PET_OR_TOY = '(?:dogs?|cats?|pupp(?:y|ies)|kittens?|hamsters?|horses?|pony|bunny|rabbits?|bird|parrot|guinea pig|gerbil|goat|stuffed [a-z]+|stuffy|stuffie|teddy(?: bear)?|plush(?:ie)?|doll|blankie|lovey|toy)';
const PET_NAME_RE = new RegExp(`^${FOOD_NAME}$`), NOT_A_PET_RE = /^(?:allerg|intoleran|free$|makes?$|gives?$|upsets?$|bothers?$|butters?$)/;
// "has a dog peanut/egg allergy", "a dog peanut and egg allergy": both foods, not a dog called Peanut.
const endsInAllergy = (rest) => {
  const m = /^((?: *(?:and|or|[/,&+])(?: (?:and|or))? *[a-z]+){1,4})[ -](?:allerg|intoleran|free\b)/.exec(rest);
  return !!m && m[1].split(/ *(?:\b(?:and|or)\b|[/,&+]) */).filter(Boolean).every(w => isKnownWord(w));
};
const NAME_ENDS = '(?= *(?:$|[.,;!()\\n]|(?:and|but|who)\\b))';

// What a form asks next. Written after a food with nothing between, it starts a new line.
const FORM_HEAD = '(?:allergy to (?:drugs?|meds?|medicines?|medications?|foods?|animals?)|(?:drugs?|meds?|medicines?|medications?|medical|foods?|other|additional|environmental|seasonal|insects?|animals?|pets?|skin|latex) allergy|(?:any )?other allergy|(?:photos?|pictures?|media)(?: (?:release|permission|consent|ok))?|epipen|inhaler|asthma|meds|medicines?|medications?|special needs|(?:dietary )?restrictions|church(?: home)?|custody|siblings|glasses|baptized)';

const AGED = '(?:older|younger|little|big|baby|twin|oldest|youngest|middle)';
const OF_HIS = `(?:his |her |their |my |our |the )?(?:${AGED} )?(?:${OTHER_KID}|twins?|mom|dad|mother|father|grandma|grandpa)\\b`;

// The second round runs on corrected spelling, with hyphens already settled.
const REWRITES_2 = [
  [/\b(?:al+erg(?:y|ies|ys|ens?|ists?|ias?)|al+erg)\b/g, 'allergy'],
  [/\bal+erg[a-z]*/g, m => (m === 'allergy' ? m : 'allergic')],
  [/\bana?[aei]?(?:ph|f)[aeiy]l[a-z]*/g, 'anaphylactic'],
  [/\bintoleran[a-z]*/g, 'intolerant'], [/\bsensitivities\b/g, 'sensitivity'],
  // "Brother is also allergic to nuts", "brother has the same nut allergy": also, so the child is
  [new RegExp(`(^|[^a-z ] ?|\\bsays )(?:(?:his|her|their|my|our|the) )?(?:${AGED} )?${REL} (?:(is|has) also|also (is|has)) (?=(?:(?:an?|very|severe|severely) )*(?:allergic|[a-z]+ (?:[a-z]+ )?allergy)\\b)`, 'g'), '$1they $2$3 '],
  [new RegExp(`\\b(?:(?:his|her|their|my|our|the) )?(?:${AGED} )?${REL} (?:has|have) (?:the )?same (?=(?:[a-z]+ ){1,3}allergy\\b)`, 'g'), 'they have '],
  [/\b(is|are|has|have|he|she|they|was|can|cannot|gets|reacts|will|should|not|mom|dad) also\b/g, '$1'],
  // "Peanut allergy NKDA": no known DRUG allergies says nothing about the peanut before it
  [/^([^]*?)\bnkda\b/g, (m, before) => (before.split('\n').pop().split(/[^a-z]+/).some(isKnownWord) ? before + ' . known none ' : before + ' none ')],
  [/\bnkda\b/g, ' none '],
  // "Food allergies: peanuts Drug allergies: none", "Allergies: nuts EpiPen: no" is a form on one line
  [/\ballergy ?(?:\/|&|,|\band\b|\bor\b) ?(?:medical|medicines?|medications?|meds)(?: (?:issues?|conditions?|needs))?(?= ?[:?-] ?(?:none|no|nil|nope)\b(?! [a-z]))/g, 'allergy'],      // "Allergies / Medical: none" is one question
  [new RegExp(`\\b([a-z]+) (?=${FORM_HEAD}(?: ?[:?]|(?: ?[=-] ?| )(?:none|no|n|nil|nope|negative|yes|y)\\b(?! (?:other|known))))`, 'g'), (m, prev) => (prev === 'allergy' || isKnownWord(prev) ? prev + ' . ' : m)],
  // "Neither can have nuts", "neither he nor his brother can have nuts", "... and neither can Ella"
  [/\bneither (?:[a-z]+ ){0,7}?(?:can|may|should|could) (?=(?:have|eat|drink|do|be|take|tolerate|touch|get)\b)/g, 'they cannot '],
  [/\bnor (can|may|should) ((?:(?:my|our|the|his|her) )?[a-z]+)\b/g, 'and $2 cannot either'],
  [/\bneither (?:can|may|should|could|must) ((?:(?:my|our|the|his|her) )?[a-z]+)(?= (have|eat|drink|be|take)\b)?/g, (m, who, verb) => (verb ? `${who} cannot` : `${who} cannot either`)],
  [/\bneither (?:of (?:them|us|the [a-z]+) )?(?:is|are) (?=(?:allowed|able|supposed)\b)/g, 'they are not '], [/\bneither (?:of (?:them|us|the [a-z]+) )?(?:is|are|has) (?=(?:allergic|any)\b)/g, 'not '],
  [/\b[a-z]+ nor (?:(?:his|her|the|my) )?[a-z]+ (?:can|may|should|could) (?=(?:have|eat|drink|be|take)\b)/g, 'they cannot '],
  // "Can have milk, nothing with nuts"
  [/\bnothing (?:with|containing|made with|that has|that contains) (?=(?:any )?([a-z]+)\b(?! (?:bothers?|makes?|hurts?|upsets?)))/g, (m, what) => (isKnownWord(what) || /^(?:red|food|tree)$/.test(what) ? ' ~ avoid ' : m)],
  // "Has his dad's peanut allergy": the child has it, and Dad had it first
  [new RegExp(`\\b(has|have|got|gets|inherited|shares?|sharing) (?:(?:all|both) )?(?:of )?(?:(?:his|her|their|my|our|the) )?(?:${AGED} )?${REL}(?<=s) (?=(?:(?!with|who|and|that|has|have|both|all)[a-z]+ ){0,3}allergy\\b)`, 'g'), 'has '],
  // "Loves milk but milk hates him", "nuts don't love him"
  [/\b([a-z]+) (?:(?:does|do) not (?:love|like|agree with)|hates?) (?=(?:him|her|them)\b)/g, (m, what) => (/^(?:it|they|that|those)$/.test(what) || isKnownWord(what) ? `${what} bothers ` : m)],
  [/= ?(?:(?:a |the )?(?:trip to |visit to )?(?:the )?)?(?:hospital|er|emergency room|911)\b/g, '= gives him hives'],
  [/\btop (?:8|9|eight|nine|14)(?: (?:foods?|allergy))?(?= *(?:$|[.,;!\n]|please\b|free\b))/g, ' something allergy '],
  // "Dairy" and "except", as a phone corrects them
  [/\b(allergic to|intolerant to|no|avoid) daily(?= *(?:$|[^a-z ]|(?:and|or|products?)\b))/g, '$1 dairy'], [/\bdaily (?=(?:products?|free)\b)/g, 'dairy '],
  [/\b(allergy|none|nothing|anything|everything|foods?|known|of|fine|ok|okay)(,?) (?:accept|expect)(?= [a-z])/g, '$1$2 except'],
  // "Has not outgrown his milk allergy" still has it, and "no change in" it neither
  [/\b(?:(?:has|have|did|does|is|will) )?(?:not|never)(?: (?:yet|fully|completely|quite|really|totally|been able to))* outgr[a-z]+\b/g, ' still '],
  [/\bno (?:changes?|improvement) (?:in|to|with)\b/g, ' still '],
  [/\bnot (?:airborne|contagious)(?= (?:[a-z]+ ){1,3}allergy\b)/g, ' mild '],
  [/\bnot sure (?:about|of)\b/g, ' maybe '],
  [/\bother allergy th[ae]n\b/g, 'allergy EXCEPT'],
  // Two nots are not a denial: "can't say he isn't allergic", "not sure she's not".
  [/\bnot not\b/g, ' maybe '],
  [/\b(?:cannot|not|never|nobody|no one) (?:be |has |have )?(?:say|said|tell|promise|swear|sure|certain)(?: that| if| whether)? [a-z]+ (?:is|are|has|have|does|do|was) not\b/g, ' maybe '],
  [/\bno longer (?:(?:is|has|have|an?|any|been|considered) )*(?=(?:(?!severe|severely|very|that)[a-z]+ )?(?:allergic|allergy|intolerant|sensitive|anaphylactic|reacts?|reacting)\b)/g, 'not '],
  [/\bnot (?:that|like|as if|true|true that) [a-z]+ (?:is|are|has|have|does|do|was) not\b/g, ' maybe '],
  [/\bneither ([a-z ]{1,30}) (?:nor|or) ([a-z ]{1,30}) (?:is|are) (?=(?:ok|okay|fine|allowed|safe)\b)/g, '$1 and $2 are not '],
  [/\b(?:not|never|cannot)(?: (?:yet|been|be|fully|completely))* ruled? out\b/g, ' maybe '],
  // Hedges are not denials either: "not sure if", "not a severe allergy".
  [/\b(?:is |are |am )?not (?:yet |entirely |totally |quite )?(?:sure|certain|confirmed|clear|known if|tested)\b/g, ' maybe '],
  [/\ballergy (?:are |is )?not (?:yet )?known\b/g, 'allergy maybe'],
  [/\b(?:(?:we|i|mom|dad|doctor|doc) (?:are |am |is )?(?:pretty |fairly |almost )?)?(?:sure|think|guess|believe|suspect) (?:that )?it (?:is|was|(?:may|might|could) be)\b/g, ' maybe '],
  [/\bno (?:idea|clue|one knows|telling)\b/g, ' maybe '],
  [/\b(?:do|does) not (?:know|think)(?: of)?(?: (?:he|she|they))?(?: is| has| have)?(?=.{0,30}\bany)/g, 'not'],
  [/\b(?:do|does) not (?:yet )?(?:know|think)\b/g, ' maybe '],
  [/\bnot (?:a |an )?(?:as |too |that |so |very |super |overly )?(?:severe(?:ly)?|serious(?:ly)?|bad(?:ly)?|terribl[ey]|deathly|life threatening|extreme(?:ly)?|very|super|just|only)\b/g, ' mild '],
  [/\botherwise (?:(?:he|she) is )?(?:fine|okay|ok|good|great|healthy)\b/g, ' '],
  // "Allergic to nothing but peanuts" is allergic to peanuts
  [/\b((?:allergic|intolerant|sensitive|reacts?|reacting|reactions?) to|allergy(?: to| is| are)?(?: ?[:?-])?) nothing but(?= (?!(?:he|she|they|we|i|the|his|her|our|my|mom|dad)\b)[a-z])/g, '$1'],
  // One word for "leave this one out" and one for "but"
  [/\b(?:with (?:the|an) ex[a-z]*ion (?:of|to|for)|except(?:ing|ion)?(?: for| is| to)?|excluding|minus|not (?:including|counting)|unless(?= [a-z]+ counts?\b)|other th[ae]n|besides|(?:aside|apart) (?:from|form)|outside of|(?:anything|nothing|everything|all) but|save for)\b/g, ' EXCEPT '],
  [/\b(?:however|although|though|tho|whereas)\b/g, ' but '],
  [/\b(?:due to|because of|bc|cuz|since(?= (?:he|she|it|they|the|we|mom|dad|grandma|grandpa)\b)|as (?=(?:he|she) is\b))\b/g, ' because '],
  [/\b(?:along with|together with|as well as)\b/g, ' and '],
  [/\bnot (?:a |much of a |a big )?(?:fan of|into|crazy about|fond of)\b/g, ' dislikes '],
  // "Foster mom", "step-dad", "Mom's note:", "Dad texted": a grown-up, and what he or she says
  [/\b(?:foster|adoptive|birth|bio|step|god) ?(?=(?:mom|mommy|mother|dad|daddy|father|parents?)\b)/g, ''],
  [new RegExp(`\\b(${GROWN_UP}|(?:aunt|auntie|uncle) [a-z]+) (?:notes?|messages?|texts?|emails?|wrote|writes|texted|emailed|messaged|called|states|stated|adds|added|advised|(?:informed|reminded|reminds|warned|warns|notified|alerted) (?:us|me)|(?:let|lets) (?:us|me) know|(?:wants|wanted) (?:us|me) to know|swears|swore|shared)(?: that)?\\b`, 'g'), '$1 says'],
  // "Brother called: he is allergic", "Sister wrote nut allergy": the messenger, as a grown-up would be
  [new RegExp(`(^|[^a-z ] ?|\\bsays )(?:(?:his|her|the) )?${OTHER_KID} (?:(?:says?|said|wrote|writes|texted|emailed|told us|reports?|reported|mentioned|swears|confirmed|confirms|noted|requests|requested|thinks|(?:reminded|informed|warned) (?:us|me)|(?:let|lets) (?:us|me) know)(?: that)?(?= [a-z]| ?[:,-])|called(?= ?[:,-]))`, 'g'), '$1mom says'],
  [/(^|[^a-z ] ?)((?:[a-z]+ ){1,3})(?:called(?= ?:)|(?:wants us to|let us) know(?: that)?|(?:told|reminded|informed|warned) us(?: that)?)/g,
    (m, start, who) => (who.trim().split(' ').every(w => !isKnownWord(w) && !/^(?:no|not|avoid|allerg[a-z]*|never|cannot|please|epipen|celiac|and|or|but)$/.test(w)) ? start + 'mom says' : m)],
  [new RegExp(`(^|[^a-z ] ?)(${OTHER_KID}) (?=(?:please|no|avoid|never|do not) (?!allerg|known|food|issues?|problems?))`, 'g'), '$1$2 : '],
  // "Friend of Lily nut allergy"
  [/\bfriends? of [a-z]+ (?!who\b|is\b|has\b|and\b|or\b|with\b|that\b)/g, 'visitor ~ '], [/(^|\n) ?friends? of [a-z]+ (?=(?:is|has) )/g, '$1visitor ~ '],
  // "Mom says bees" is "Mom: bees", and "bees per mom" is about the bees
  [new RegExp(`(^|[^a-z ] ?)((?:his |her |the )?${GROWN_UP}|(?:aunt|auntie|uncle) [a-z]+) (?:says?|said|reports?|reported|requests?|requested|asks?|asked|mentions?|mentioned|noted|feels?|felt|suspects?|suspected|believes?|believed|insists?|insisted|confirms?|confirmed|advises?|thinks?) (?=[a-z\\d])`, 'g'), (m, start, who) => `${start}${who.replace('teacher', 'mom')} : `],
  [new RegExp(`([a-z]) (?=(?:as )?(?:per|via|according to) (?:his |her |the )?${GROWN_UP}(?: *$| *[^a-z ]))`, 'g'), '$1 ~ '],
  [/\bkeep ((?:[a-z]+ ){1,3})and ((?:[a-z]+ ){1,3})(?=away\b)/g, (m, one, two) => ([one, two].every(x => x.trim().split(' ').some(isKnownWord)) ? `keep ${one}away and keep ${two}` : m)],
  // "No meds peanut allergy" is two things, "no medication allergy" is one
  [/([a-z]) (?=no (?:photos?|pictures?|meds|medications?|siblings)\b)/g, '$1 ~ '],
  [/\bno (?:meds|medications?|medicines?|epipen|inhaler|photos?|pictures?)(?= (?!(?:and|or|allergy|allergic|intolerant|reactions?|needed|necessary|required|for|at|on|in|to|taken|given|please|but|with|because|if|yet|other|EXCEPT|issues?|problems?|sensitivity|restrictions?|today|tonight|currently|now)\b)[a-z])/g, '$& ~'],
  [/\bno (?:[a-z]+ )?(?:meds|medications?|medicines?|photos?|pictures?|epipen|inhaler|issues?|problems?|concerns?|conditions?|restrictions?)(?= (?:(?:very|highly|severely|also) )?allergic to [a-z])/g, '$& ~'],
  [/\bno (?:[a-z]+ )?(?:issues?|problems?|concerns?|conditions?|restrictions?)(?= ([a-z]+) (?:[a-z]+ ){0,2}?allergy\b)/g, (m, next) => (isKnownWord(next) || /^(?:severe|mild|bad)$/.test(next) ? `${m} ~` : m)],
  // ... and so is "No dogs peanut allergy"
  [/\bno ((?:dogs|cats|pets|horses|animals)(?: (?:and|or) (?:dogs|cats|horses))?)(?= ([a-z]+) (?:[a-z]+ )?allergy\b)/g, (m, pets, next) => (isKnownWord(next) && !PET_WORD_RE.test(next) ? `no ${pets} ~` : m)],
  // "My other daughter has it": not the one this tag is for
  [/\b(?:an)?other (?:son|daughter|boy|girl|kid|child|twin)\b/g, 'sibling'], [/\bother (?:sons|daughters|boys|girls|kids|children|twins)\b/g, 'siblings'],
  // The powder people eat, not the insect; "bee pollen dust" may be a list
  [/\bbee pollen(?= ?(?:$|[^a-z ]|(?:and|or|allergy)\b))/g, 'pollen'],
  // Names: "goes by Peanut", "a dog named Cashew", "Mrs. Fish", "Peach Street"
  [/\b(?:nicknamed?|named|called(?! (?:if|when|for|about|before|after|in|to|and|or)\b)|goes by|go by|answers to|known as|name is|nickname is|likes to be called|calls? (?:him|her|them|me)(?! (?:if|when|for|at|about|with|on|before|and|or|to)\b))(?: is)?\s*[:-]?\s*([a-z]+)(?: ([a-z]+))?/g,
    (m, first, last, at, all) => (!last ? ' aname ' : !isPlainWord(first) && isSurname(last, all.slice(at + m.length, at + m.length + 14)) ? ' aname ' : ` aname ${last}`)],
  [new RegExp(`\\b(${OTHER_KID}) is ([a-z]+) ([a-z]+)`, 'g'),                // "his friend is Jackson Pollock"
    (m, who, first, last, at, all) => (!isPlainWord(first) && isSurname(last, all.slice(at + m.length, at + m.length + 14)) ? `${who} is aname ` : m)],
  [/\b[a-z]+ ?[(,-] ?(?:(?:is|a|his|her|the) )*nickname\b\)?/g, ' aname '],   // "Kiwi (nickname)"
  [/\b[a-z]+ is (?:his|her|their) (?:nickname|name|last name)\b/g, ' aname '],
  [/\b(?:mr|mrs|ms|miss|pastor|coach|dr) (?!says|said|avoid|no\b|not\b|allerg|thinks|wants|confirmed|told|and\b|or\b|is\b|has\b)([a-z]+)(?= ?([a-z]*))/g, (m, name, next) => (isKnownWord(name) && ((/s$/.test(name) && countsAlone(name)) || /^(?:allerg|intoler|(?:makes?|gives?|causes?|upsets?|bothers?)$)/.test(next)) ? m.replace(' ', ' ~ ') : ' aname ')],   // "Mom has MS nut allergy"
  // "His dog Peanut comes along" is a name; "has a dog peanut allergy" and "our dog
  // eggs make her sick" are two things, and the pet ends where the food begins.
  [/\b(his|her|our|their|the|my|family|pet|a) (dog|cat|puppy|kitten|hamster|horse|pony|bunny|rabbit|bird|fish) ([a-z]+)\b(?= *([a-z]*))/g,
    (m, whose, pet, name, next, at, all) => (!isKnownWord(name) || /^(?:hair|fur|dander|pets?)$/.test(name) ? m
      : PET_NAME_RE.test(name) && (next ? !NOT_A_PET_RE.test(next) : !/s$/.test(name)) && !endsInAllergy(all.slice(at + m.length)) ? `${whose} ${pet} aname ` : `${whose} ${pet} ~ ${name}`)],
  [new RegExp(`\\b((?:the|our|his|her|my|their) (?:[a-z]+ )?${PET_OR_TOY} (?:is|are)) ${FOOD_NAME}(?: and ${FOOD_NAME})?${NAME_ENDS}`, 'g'), '$1 aname'],
  [new RegExp(`(?<!\\b(?:to|from|no|avoid|and|or) )\\b${FOOD_NAME} (?:(?:is|are) |\\( ?|(?=the stuffed ))(?:the|our|his|her|my|their|an?) (?=(?:(?!allerg)[a-z]+ )?${PET_OR_TOY}${NAME_ENDS})`, 'g'), 'aname is her '],
  [/\b([a-z]+) (?=(?:soccer|baseball|football|basketball|hockey|softball|swim|street|st|road|rd|lane|ln|avenue|ave|drive|court|circle|blvd|boulevard|creek|grove|harbou?r|island|river|village|heights|township|hills?|ridge|valley|park|lake|beach|county|city|elementary|academy|preschool|daycare|church|queen|team|league|troop|farms?|barn|ranch|show|camp|costume|factory|company|restaurant|cafe|bakery|shop|store|movie|song|shirt|pajamas|toy)\b)/g,
    (m, name) => (isKnownWord(name) ? ' aname ' : m)],
  [/\b([a-z]+) (?=family\b)/g, (m, name) => (isKnownWord(name) && !countsAlone(name) ? ' aname ' : m)],     // the Berry family, not "penicillin family"
  [/(\ballergy ?[:?]) *- *(?=\n|$)/g, '$1 none'],                       // "Allergies: -"
  [/\b(allergic|allergy|celiac|anaphylactic) (?=(?:just|only)\b)/g, '$1 ~ '],         // "not allergic just sensitive to milk"
  [/\ballergic to (?:nothing|none)\b/g, 'not allergic'],
  [/\bcannot (?:(?:live|go) without|stop|say no to)\b/g, ' loves '],
  [/\bunless (?:you count|it is)\b/g, ' EXCEPT '],
  [/\bas a (?:child|kid|baby)\b/g, ' '],
  // "His cousin who sits with him is allergic"
  [new RegExp(`\\b(${REL}) (?:who|that) (?:(?!(?:he|she|child|son|daughter|says?|said|told|tells?|thinks?|knows?|noticed|found|mentioned|reports?|confirmed|worried|asks?|asked)\\b)[a-z]+ ){1,8}?(?=(?:is|are|was|has|have|gets?|cannot)\\b)`, 'g'), '$1 who '],
  // "Mom (Beth) is allergic"
  [new RegExp(`\\b(${REL}) \\(([a-z]+)\\)`, 'g'), (m, who, name) => (isKnownWord(name) ? m : who)],
  [new RegExp(`\\b([a-z]+) \\((?:his |her )?(${OTHER_KID})\\)`, 'g'), (m, name, who) => (isPlainWord(name) ? m : who)],
  // The writer is a parent: "his mom and I are", "me and his dad", "I am allergic to it myself"
  [new RegExp(`\\b(?:his|her|my) (?:mom|mother|dad|father|husband|wife) and (?:i|me)\\b|\\b(?:me|i) and (?:his|her|my) (?:mom|mother|dad|father|husband|wife)\\b`, 'g'), (m) => (/my (?:mom|mother|dad|father)/.test(m) ? 'he' : 'parents')],
  // He AND his dad: he is one of them
  [new RegExp(`\\b(?:he|she|him|her|(?:my|our) (?:son|daughter|boy|girl)) (?:and|&) ${OF_HIS}`, 'g'), 'he '],
  [new RegExp(`(^|[^a-z ] ?|\\bboth )([a-z]+) (?:and|&) ${OF_HIS}`, 'g'), (m, start, name) => (isPlainWord(name) ? m : start + 'he ')],      // "Ella and her sisters"
];

// Brothers and sisters who are not said to be HIS are all the children of the family,
// him too: "Siblings all allergic to nuts", "both brothers have an egg allergy". Only
// not when the note goes on to say that he has nothing.
const ALL_OF_THEM_RE = /(^|[^a-z0-9 ] ?|\b(?:all|both|we|per|says?|said) )(?:(?:all|both|the|my|our|of|two|three|four|five|\d) )*(?:siblings|sibs|(?:brothers?|sisters?) (?:and|&) (?:brothers?|sisters?)|brothers|sisters)\b/g;
const NAMES_RE = /\b(siblings|brothers|sisters) ?: ?([a-z]+(?: ?(?:,|&|and) ?[a-z]+)*)(?= *(?:$|[.;\n]))/g;      // "Siblings: Olive, Ginger"
const NOT_HIM = '(?:he|she|child|(?:my|our) (?:son|daughter))';
const HE_HAS_NOT = `(?:${NOT_HIM} (?:is|does|has|did) not(?: allergic| have (?:it|them|that|one|any|(?:an |any )?allergy))?|(?:just |only )?not (?:him|her|he|she|child)|${NOT_HIM} (?:has|have) no allergy|no allergy for (?:him|her)|${NOT_HIM} can (?:eat|have) (?:all|anything|everything|whatever))`;
const HE_IS_FINE = `${NOT_HIM} (?:is|are) (?:fine|ok|okay|good)`;
const HE_HAS_NOT_RE = new RegExp(`^${HE_HAS_NOT}$`), HE_IS_FINE_RE = new RegExp(`^${HE_IS_FINE}$`);
const NOT_HIM_RE = new RegExp(`(?:^|[^a-z ] ?|\\b(?:and|but) )(?:${HE_HAS_NOT}|${HE_IS_FINE})(?= *(?:$|[^a-z ]|(?:and|but)\\b))`);

// Two thoughts, or two children, with nothing between them. The second one keeps its
// own meaning: a "no" or a relative in the first never reaches into it.
const isName = (word) => !!word && /^[a-z]{2,}$/.test(word) && !isPlainWord(word) && !NOT_A_NAME_RE.test(word) && !isAdjective(word);
const isAdjective = (word) => /(?:ly|ing|ed|ous|ful|ish)$/.test(word) && !NAMES_LIKE_THAT.has(word);
const NAMES_LIKE_THAT = new Set('lily lilly emily kelly molly polly holly sally billy willy carly kimberly beverly shelly nelly elly ally charly fred ted ned ed jared alfred wilfred mohammed ahmed sterling'.split(' '));
const endsThought = (word) => /^(?:allergy|allergic|anything|none|celiac)$/.test(word) || isKnownWord(word);
const RUN_TOGETHER = [
  // "Ellie has no allergies Jack is allergic to nuts", "Ty no allergies Bo no nuts", "... 1 girl allergic to ..."
  [/\b([a-z]+) (?=((?:\d+ )?[a-z]+) (?:is|has|does|did|cannot|gets|reacts|carries|allergic|no|avoids?|not)\b)/g,
    (m, prev, who) => (endsThought(prev) && !(prev === 'allergic' && who === 'to') && (isName(who) || /^\d+ (?:boy|girl|child|kid|son|daughter)$/.test(who)) ? prev + ' ~ ' : m)],
  [/\b([a-z]+) (?=([a-z]+) ([a-z]+)(?: allergy)?(?= *(?:$|[^a-z ])))/g, (m, prev, who, what) => (/^(?:allergy|anything)$/.test(prev) && isName(who) && isKnownWord(what) ? prev + ' ~ ' : m)],
  [/\b([a-z]+) (?=([a-z]+) ?:)/g, (m, prev, who) => (endsThought(prev) && (isName(who) || /^(?:pickup|mom|dad|grandma|grandpa|brother|sister|child|contact|phone|grade|birthday|teacher|medications?|meds|medicines?|club)$/.test(who)) ? prev + ' ~ ' : m)],
  // "not allergic to milk still allergic to eggs", "... just eggs", "... anymore only eggs", "no food allergies is allergic to bees"
  [/\b([a-z]+)( anymore| any more)? (?=(?:(?:is|but|still|just|only|has|now) )+(?:an? )?(?:allergic|([a-z]+)\b))/g,
    (m, prev, more, next, at, all) => ((more || (endsThought(prev) && !PET_WORD_RE.test(prev))) && (!next || isKnownWord(next)) && /\b(?:not|no|outgr[a-z]+)\b/.test(all.slice(0, at)) ? prev + ' ~ ' : m)],
  [/\b(no (?:[a-z]+ )?allergy to (?:foods?|medicines?|medications?|meds|animals|anything))(?= allergic to\b)/g, '$1 ~'],
  [/\bno drug allergy (?=food\b)/g, 'no drug allergy ~ '],
  // "Ella also" at the end of a thought is "Ella too"; "peanuts make Theo sick" is him
  [/\b([a-z]+) also(?=(?: (?:please|thanks|per [a-z]+))? *(?:$|[.,;!()\n~-]))/g, '$1 too'],
  [/\b(makes?|gives?|made|gave) ([a-z]+) (?=(?:(?:very|really|so) )?(?:sick|ill|throw|puke|vomit|itch|itchy|sneeze|wheeze|cough|hives|swell|an? (?:bad )?(?:rash|reaction|stomach|tummy)|rash)\b)/g, (m, verb, who) => (isChildName(who) ? `${verb} him ` : m)],
  // "Doctor confirmed kiwi"
  [/\b(doctor|doc|dr|allergist|nurse|school|pediatrician) (says?|said|confirmed|confirms|thinks?|suspects?|found) (?=([a-z]+(?: (?:and|or) [a-z]+)?) *(?:$|[^a-z ]))/g, (m, who, says, what) => (what.split(' ').every(w => /^(?:and|or)$/.test(w) || isKnownWord(w)) ? `${who} ${says} ~ ` : m)],
  // "No allergies peanuts"
  [/\b(no (?:known )?allergy) (?=([a-z]+(?: [a-z]+)?) *(?:$|[^a-z ]))/g, (m, no, what) => (what.split(' ').every(isKnownWord) ? no + ' ~ ' : m)],
  // "Eggs just like mom", "milk same as brother"
  [new RegExp(`\\b([a-z]+) (?=(?:(?:just|exactly) )?(?:like|same as) (?:(?:his|her|my|our|the) )?${REL}(?: (?:please|thanks|per [a-z]+))?(?: *$| *[^a-z ]))`, 'g'), (m, prev) => (isKnownWord(prev) ? prev + ' ~ ' : m)],
  // "Mom has concerns about eggs", "Dad is strict about red dye", "Mom does not want any milk",
  // "Mom has Ben off dairy", "Mom had her tested for eggs": it is about the child.
  [new RegExp(`\\b(${GROWN_UP}(?: [a-z]+)?) (?:(?:has|have) (?:(?:some|big|real) )?(?:concerns?|questions?) (?:about|with|over)|(?:(?:is|are) )?(?:(?:very|really|a little|so) )*(?:concerned|worried|strict|careful|nervous|cautious|scared|afraid|terrified|paranoid) (?:about|with|of)|(?:does|do) not want(?: (?:him|her|he|she|them|child|any|to|have|having|eating|near|around))*|(?:has|have) (?:cut out|eliminated|removed|taken out|stopped)|(?:has|have) (?:us|him|her|he|she|them|child|([a-z]+)) (?:off|avoid|avoiding)(?: of)?|(?:has|have|had|is|are) (?:(?:him|her|them|child|getting|having|been|([a-z]+)) )*(?:tested|testing) for)(?: (?:all|any|the))? (?=([a-z0-9]+))`, 'g'),
    (m, who, n1, n2, what) => ((isKnownWord(what) || /^(?:red|food|tree|bee)$/.test(what)) && !(/(?:scared|afraid|terrified) of/.test(m) && isCreature(what)) && [n1, n2].every(w => !w || isName(w)) ? `${who} : avoid ` : m)],
  // "Sister has a nut allergy please no nuts"
  [/\b([a-z]+) (?=please (?:no|do not|avoid|keep|send|never)\b)/g, (m, prev) => (endsThought(prev) ? prev + ' ~ ' : m)],
  [/\b([a-z]+) (?=(?:avoid|no|not) for (?:both|either)\b)/g, (m, prev) => (endsThought(prev) ? prev + ' ~ ' : m)],
  // "Milk no eggs no" is one answer for each
  [/(?<!\bno )\b([a-z]+) no (?=([a-z]+) no\b)/g, (m, a, b) => (isKnownWord(a) && isKnownWord(b) ? `${a} no ~ ` : m)],
  // "His dad is allergic too so shrimp allergy"
  [/\bso (?=(?:(?:red|food|tree|bee) )?([a-z]+)\b)/g, (m, what) => (isKnownWord(what) ? '~ ' : m)],
  // "No bread celiac", "... allergic to nuts do not send any home"
  [/\bno ([a-z]+) (?=celiac\b(?! allergy))/g, (m, what) => (isKnownWord(what) ? `no ${what} ~ ` : m)],
  [/\b([a-z]+) (?=(?:do not|never) (?:send|give|serve|let|feed|share|offer)\b)/g, (m, prev) => (endsThought(prev) ? prev + ' ~ ' : m)],
  [/\b(not (?:[a-z]+)) (?=allergic *(?:$|[^a-z ]))/g, (m, one) => (isKnownWord(one.slice(4)) ? one + ' ~ ' : m)],
];

// "No asthma allergic to nuts", "no phone call mom egg allergy", "does not have a bible allergic
// to eggs": the "no" is about the asthma, the phone, the bible. "No known nut allergy" and
// "no history of any egg allergy" have only words that belong to the allergy in between.
const AFTER_NO_RE = /\b(no|not have) (?:(?:an?|any) )?([a-z][a-z ]*)/g;
const HOW_BAD_RE = /^(?:is|has|have|an?|very|severe|severely|highly|mild|bad|still)$/;
const KEEPS_NO_RE = /^(?:that|who|which|if|because|been|he|she|they|and|or|allergy|allergic|intolerant|history|sign|evidence|diagnosi|diagnosis|test|risk|reaction|EXCEPT)$/;
function breakAfterNo(text) {
  return text.replace(AFTER_NO_RE, (m, no, tail) => {
    const words = tail.trim().split(' ');
    for (let k = 1; k < Math.min(words.length, 7); k++) {
      const before = words[k - 1];
      if (KEEPS_NO_RE.test(singular(before)) || isKnownWord(before)) return m;
      let at = k;
      while (at < words.length && HOW_BAD_RE.test(words[at])) at++;
      const starts = (words[at] === 'cannot' && words[at + 1] === 'have') || (words[at] === 'allergic' && words[at + 1] === 'to') || (words[at] === 'celiac' && words[at + 1] !== 'allergy') || (words[at] === 'lactose' && words[at + 1] === 'intolerant') ||
        (isKnownWord(words[at] || '') && (words[at + 1] === 'allergy' || (words[at + 2] === 'allergy' && PHRASES.has(singular(words[at]) + ' ' + singular(words[at + 1])))));
      if (!starts) continue;
      if (!/^(?:is|has)$/.test(words[k]) && !words.slice(0, k).some(w => !FILLER.has(singular(w)))) return m;
      return `${m.slice(0, m.length - tail.length)}${words.slice(0, k).join(' ')} ~ ${words.slice(k).join(' ')}${/ $/.test(tail) ? ' ' : ''}`;
    }
    return m;
  });
}

// A new sentence with no comma: "no peanut butter she is allergic".
const RUN_ON_RE = /\b([a-z]+) (?=(?:he|she|they|child|(?:my|our) (?:son|daughter|child|boy|girl)|son|daughter) (?:is|has|cannot|does|can|gets|reacts|loves|likes|carries|breaks)\b(?!(?<=is) *(?:$|[^a-z ])))/g;   // not "eggs she is." 
const NO_BREAK_AFTER = new Set('if when whenever that what which while after before until unless think thinks thought says said say know knows believe hope sure why how where as anything food foods thing things everything stuff only and or maybe but because so once told does is you swear swears claim claims insist insists'.split(' '));
// "Allergic to eggs, nuts likes trains": the list of what he may not have ends at the food.
const LIST_THEN_VERB_RE = /\b([a-z]+) (?=(?:(?:really|also|just|he|she) )*(?:loves|likes|enjoys|hates|plays|wears|sits|goes|rides with|wants|needs (?:help|a|to)|lives|reads|sings|does not (?:like|swim|talk|speak|sit|read|want)|cannot (?:swim|read|sit|see|hear|wait|stay)|(?:mom|dad|grandma|grandpa|brother|sister) (?:is|has|picks|works|drives|pays|brings|will))\b)/g;
// "allergic to cats we have a dog", "cat allergy has two dogs". Not when more things
// follow, they may be the rest of the list: "egg allergy has a dog, bananas".
const HAS_PET_RE = /\b([a-z]+) (?=(?:(?:we|i|they) )?(?:has|have|got|own|owns) (?:(?:an?|one|two|three|four|\d+|some|our own) )?(?:[a-z]+ )?(?:dog|cat|puppy|kitten|hamster|horse|pony|bunny|rabbit|bird)(?:s|ies)?\b)/g;
const isCreature = (word) => (PHRASES.get(singular(word)) || []).some(h => ANIMALS.has(h.token) || /^(?:BEES|WASP|BITES)$/.test(h.token));      // Mom is afraid of dogs
const PET_WORD_RE = /^(?:dog|cat|puppy|puppies|kitten|hamster|horse|pony|ponies|bunny|bunnies|rabbit|bird)s?$/;
// "allergic to tree nuts can eat peanuts", "it gives her a rash tylenol is ok"
const NEW_VERB_RE = /\b([a-z]+) (?=(?:can|cannot) (?:have|eat|drink|take|be around)\b(?! (?:it|them|any)\b)|(?:very |highly |severely )?allergic to\b)/g;
const NEW_ITEM_RE = /\b(?:([a-z]+) )?([a-z]+) ([a-z]+) (?=(?:(?:is|are) )?(?:ok|okay|fine)\b|(?:makes?|gives?|upsets?|bothers?) (?:him|her|his)\b)/g;
// "milk not eggs", "NO NUTS NO DAIRY", "peanut allergy no epipen"
const NEXT_NO_RE = /\b([a-z]+\d*) (?=(no|not|avoid) (?:to )?([a-z]+))/g;
const GOES_WITH_NOT = new Set('is are was were am do does did has have had will would can could may might should must if or and but because still just probably definitely'.split(' '));

// "I am allergic to nuts" may be the child's own words. It is the parent's only
// when the note says "my son", "myself", or "he" with nobody else he could be.
const PARENT_WRITES_RE = /\b(?:my|our) (?:son|daughter|kids?|child|children|boy|girl|husband|wife)\b|\bi (?:am|have) (?:(?!and\b|can\b)[a-z]+ ){1,6}myself\b/;
const I_AM_ALLERGIC_RE = /\bi (?:am|have) ((?:(?!child|son|daughter|kid|boy|girl|with\b)[a-z]+ ){0,4}?(?:allergic|allergy|intolerant|anaphylactic|celiac)\b)/g;

// "This is Eli. Ella is allergic to peanuts but Eli is fine": the note says whose tag
// it is and that he has nothing, so what another name has is not his. Without the
// "this is" nobody can tell which of the two is at the door, and it prints.
const THIS_ONE_IS_FINE_RE = /\bthis is ([a-z]+)\b[^]*\b\1 is (?:fine|ok|okay|not(?: allergic)?)(?= *(?:$|[^a-z ])| (?:and|but|just so|too)\b)/;
const NAME_HAS_IT_RE = /\b([a-z]+) (?=(?:is|has) (?:[a-z]+ ){0,5}(?:allergic|allergy|intolerant|celiac)\b)/g;

// A paper form: "[x] peanuts [ ] eggs" -> "peanuts: yes", "eggs: no". Only when
// every box stands before its word, never "peanuts [ ] eggs [x]".
function readBoxes(text) {
  const first = text.search(/\[ ?x? ?\]/);
  if (first < 0 || !/\[ ?x ?\]/.test(text) || !/\[ ?x? ?\] ?[a-z][^\[]*$/.test(text)) return text;
  const head = text.slice(0, first);
  if (/[a-z]/.test(head) && (!/[:\n?] *$/.test(head) || (head.match(/[a-z]+/g) || []).some(isKnownWord))) return text;
  return head + text.slice(first).replace(/\[ ?(x?) ?\] ?([a-z ]+)/g, (m, x, what) => `\n${what}: ${x ? 'yes' : 'no'}\n`);
}

function tidy(note) {
  let text = note;
  let cut = false;
  if (text.length > 100 * MAX_CHARS) { text = text.slice(0, 100 * MAX_CHARS); cut = true; }
  // Squeeze runs first, so 50,000 dashes are one dash; new lines are kept.
  text = text.replace(/\r\n?|[\u2028\u2029\v\f]/g, '\n').replace(/[^\S\n]+/g, ' ')
    .replace(/([^\w\s])(?: ?\1)+/g, '$1').replace(/\n[ \n]*\n/g, '\n\n');
  if (text.length > MAX_CHARS) { text = text.slice(0, MAX_CHARS); cut = true; }
  for (const [from, to] of EMOJI) text = text.replace(from, ` ${to} `);
  text = text.replace(/\b(M(?:rs?|s)\.?|(?:[Ff]riends? of|[Ww]ith|[Bb]y) [A-Z][a-z]+) Berry\b(?! ?[Aa]l+erg| [Ff]ree)/g, '$1 aname');      // a surname: nobody is allergic to one Berry
  text = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  text = readBoxes(text.replace(/[\u2611\u2612]/g, '[x]').replace(/\u2610/g, '[]').replace(/\[ ?[\u2713\u2714] ?\]/g, '[x]'));
  for (const [from, to] of REWRITES) text = text.replace(from, to);
  // A dash beside a space is punctuation, one inside a word is only a joiner.
  text = text.replace(/(\w)-(?=\w)/g, '$1 ').replace(/-/g, ' - ');
  const seen = new Map();
  text = text.replace(/[a-z]+/g, (word) => {
    if (!seen.has(word)) seen.set(word, fixSpelling(word));
    return seen.get(word);
  });
  text = text.replace(/ {2,}/g, ' ');
  for (const [from, to] of REWRITES_2) text = text.replace(from, to);
  if (/\balpha gal\b/.test(text)) text = text.replace(/\b(?:from|by|after) (?:an? |the )?(?:lone star )?ticks?(?: bites?)?\b/g, ' ');   // what caused it, not a second allergy
  if (PARENT_WRITES_RE.test(text) || (/\b(?:he|she)\b/.test(text) && !REL_ANY_RE.test(text))) text = text.replace(I_AM_ALLERGIC_RE, 'parent is $1');
  const me = THIS_ONE_IS_FINE_RE.exec(text);
  if (me) text = text.replace(NAME_HAS_IT_RE, (m, name) => (name.slice(0, 3) === me[1].slice(0, 3) || isPlainWord(name) ? m : 'sibling '));
  text = breakAfterNo(text);
  text = text.replace(NAMES_RE, (m, head, names) => (names.split(/ *(?:,|&|\band\b) */).every(w => FIRST_NAMES.has(w) || w === 'hazel' || isName(w)) ? head + ' aname' : m));
  if (!NOT_HIM_RE.test(text)) text = text.replace(ALL_OF_THEM_RE, '$1they');
  for (const [from, to] of RUN_TOGETHER) text = text.replace(from, to);
  text = text.replace(RUN_ON_RE, (m, prev) => (NO_BREAK_AFTER.has(prev) ? m : prev + ' ~ '));
  const before = (all, at) => all.slice(Math.max(0, at - 200), at).split(/[.;!\n~]/).pop();
  text = text.replace(LIST_THEN_VERB_RE, (m, prev, at, all) => (isKnownWord(prev) && !PET_WORD_RE.test(prev) && /\bno\b/.test(before(all, at)) || isKnownWord(prev) && !PET_WORD_RE.test(prev) && (isCue(before(all, at)) || /\bepipen\b/.test(before(all, at))) ? prev + ' ~ ' : m));
  text = text.replace(HAS_PET_RE, (m, prev, at, all) => {
    const rest = all.slice(at + m.length).match(/^[^.;!\n]*/)[0].match(/[a-z]+/g);
    return (prev === 'allergy' || isKnownWord(prev)) && rest.every(w => !isKnownWord(w) || PET_WORD_RE.test(w)) ? prev + ' ~ ' : m;
  });
  text = text.replace(NEW_VERB_RE, (m, prev) => (prev === 'allergy' || isKnownWord(prev) ? prev + ' ~ ' : m));
  text = text.replace(NEW_ITEM_RE, (m, one, two, three) => {
    const twoWords = PHRASES.has(singular(two) + ' ' + singular(three));              // "peanut butter is ok"
    const prev = twoWords ? one : two, first = twoWords ? '' : one;
    if (!prev || !isKnownWord(three) || NO_BREAK_AFTER.has(prev) || FILLER.has(singular(prev)) || (!first && !isKnownWord(prev))) return m;
    return `${first ? first + ' ' : ''}${prev} ~ ${twoWords ? two + ' ' : ''}${three} `;
  });
  text = text.replace(NEXT_NO_RE, (m, prev, no, next, at, all) => {
    const thingBefore = prev === 'allergy' || isKnownWord(prev) || (no === 'not' && !GOES_WITH_NOT.has(prev));
    const thingAfter = isKnownWord(next) || /^(?:known|epipen|other|drug|med|medicine|medication|further|additional)$/.test(next) || (next === 'problem' && /\bno $/.test(all.slice(0, at)));   // "no egg no nut no problem"
    return thingBefore && thingAfter ? prev + ' ~ ' : m;
  });
  return { text, cut };
}

// == Step 2: cut the text into pieces ========================================
const SPLIT_RE = new RegExp('(\\n+|[.;!?,:()\\[\\]{}/=|~&+\u2022]| - |' +
  '\\b(?:and|or|nor|plus|but|EXCEPT|because|then|also)\\b|' +
  '\\bso (?=(?:no|we|he|she|they|please|do(?! (?:the|they|both|all|my|our|kids|boys|girls))|avoid|keep|cannot|not|use|only|just|tylenol|motrin|advil|ibuprofen|acetaminophen|child|carries|has|is allergic|allergic|avoids?|never|this|absolutely|foods? allergy|be careful|careful|watch|keep|none|test|treat|assume|maybe|(?:severe|mild|bad) |allergy|(?:(?:my|our) )?[a-z]+ (?:is|are|has|have|cannot|can|must|should|gets|reacts|carries|avoids?|needs|breaks|swells))\\b))');
const SAME_LINK = { '&': 'and', '+': 'and', plus: 'and', also: 'and', then: 'and', nor: 'or' };
const SENTENCE_LINKS = ['start', '.', ';', '!', '\n'];

// Every piece knows the marks between it and the piece before it (`links`).
function splitPieces(text) {
  const parts = text.split(SPLIT_RE);
  const pieces = [];
  let links = new Set(['start']);
  parts.forEach((part, i) => {
    if (i % 2) {                                   // the odd ones are the marks
      const mark = part.trim() || '\n';
      links.add(SAME_LINK[mark] || mark);
      return;
    }
    const words = part.match(/[a-z0-9]+/g);
    if (!words) return;
    for (const half of cutBeforeNo(words.join(' '))) {
      pieces.push({ words: half.split(' '), text: half, links });
      links = new Set(['~']);
    }
    links = new Set();
  });
  pieces.forEach((p, i) => {
    p.after = pieces[i + 1] ? pieces[i + 1].links : new Set();
    // A comma before the new line: the line was only too long.
    p.newSentence = SENTENCE_LINKS.some(m => p.links.has(m)) && !(p.links.has(',') && p.links.has('\n'));
    p.bullet = p.links.has('\u2022') || (p.newSentence && p.links.has('-'));
    describe(p);
  });
  return pieces;
}

// "Allergic to peanuts milk is no problem", "eggs make her sick not an allergy":
// a "no" that comes after a plain allergy never takes it back.
function cutBeforeNo(text) {
  const m = deniesAllergy(text) ? DENIAL_RE.exec(text) : NOT_A_REACTION_RE.exec(text);
  if (!m || !m.index) return [text];
  const first = text.slice(0, m.index - 1);
  const warns = [STRONG_RE, HARD_REACTION_RE, SOFT_REACTION_RE, INSTRUCTION_RE].some(re => re.test(first));
  return warns && !/\btest/.test(first) && findItems(first.split(' ')).items.length ? [first, text.slice(m.index)] : [text];
}

// == Step 3: what does one piece say? ========================================
function singular(word) {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && /(?:ch|sh|x|ss|o)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && (/[^sui]s$/.test(word) || (word.length > 4 && word.endsWith('is')))) return word.slice(0, -1);   // kiwis, not "this"
  return word;
}

// phrase -> [{ token, tier }], built once from the lists above.
const PHRASES = new Map();
function addPhrases(list, token, tier) {
  for (const phrase of (list || '').split(',')) {
    const key = phrase.trim().split(/\s+/).map(singular).join(' ');
    if (!key) continue;
    if (!PHRASES.has(key)) PHRASES.set(key, []);
    PHRASES.get(key).push({ token, tier });
  }
}
for (const v of VOCAB) for (const tier of ['alone', 'cued', 'listed']) addPhrases(v[tier], v.token, tier);
for (const tier of ['cued', 'helper', 'listed']) addPhrases(UNLISTED[tier], GENERIC, tier);
addPhrases(NOT_AN_ALLERGEN, null, 'none');
// "Almond milk only" has always flagged both: a nut, and a child off dairy. As
// something to keep away ("no almond milk") it is a nut and nothing else.
const NUT_MILK = 'almond milk, almondmilk, cashew milk, nut milk';
addPhrases(NUT_MILK, 'NUTS', 'alone');
for (const milk of ['oat milk', 'rice milk']) addPhrases(milk, GENERIC, 'cued');
addPhrases('soy milk only, only soy milk', 'SOY', 'cued');
addPhrases(NUT_MILK + ', soy milk only, only soy milk, oat milk, rice milk, oat milk only, rice milk only, only oat milk, only rice milk', 'DAIRY', 'instead');

function isKnownWord(word) {
  const hits = PHRASES.get(singular(word));
  return !!hits && hits.some(h => h.token && h.tier !== 'listed');
}

// A word this file knows in some way, so it is hardly anybody's name.
const isPlainWord = (word) => PHRASES.has(singular(word)) || FILLER.has(singular(word)) || STOPPER.has(singular(word));

// "Name is Hazel Walnut": only words that really are last names, never "Emma dairy",
// and only when nothing about an allergy can follow.
const SURNAMES = new Set('almond walnut pecan berry fish pollock salmon trout wheat rice bean pepper cherry peach plum lemon olive lamb bird hay oak birch cedar'.split(' '));
const isSurname = (word, next) => SURNAMES.has(word) && /^\s*(?:$|[.;!)\n])|^ (?:no relation|lol|who|picks)\b/.test(next);

// "Mom: Olive", "Contact: Jane Berry": a name, not a food. "Mom: eggs" is not a name.
const FIRST_NAMES = new Set('olive ginger cherry honey basil clementine pepper kitty kitten candy bunny robin'.split(' '));
function isSomebody(p, isLabel = true) {
  if ((p.items || []).some(i => i.end - i.at > 1 || !(SURNAMES.has(p.words[i.at]) || FIRST_NAMES.has(p.words[i.at])))) return false;
  const [first, ...others] = p.words.filter(w => !/^\d/.test(w)), end = others.length ? others[others.length - 1] : first;
  if (!others.length) return FIRST_NAMES.has(first) || (isLabel && SURNAMES.has(first));      // "Last name: Fish", but "Mom: fish"
  return others.length < 3 && (FIRST_NAMES.has(first) || !isPlainWord(first)) && (SURNAMES.has(end) || !isPlainWord(end));
}

const countsAlone = (word) => (PHRASES.get(singular(word)) || []).some(h => h.tier === 'alone');

// Longest phrase first: "peanut butter" is a nut, never a butter.
function findItems(words) {
  const single = words.map(singular);
  const items = [], rest = [];
  for (let i = 0; i < words.length;) {
    let size = Math.min(4, words.length - i), hits = null;
    for (; size > 0; size--) {
      hits = PHRASES.get(single.slice(i, i + size).join(' '));
      if (hits) break;
    }
    if (hits) { for (const h of hits) if (h.token) items.push({ token: h.token, tier: h.tier, at: i, end: i + size }); i += size; }
    else { rest.push(words[i]); i++; }
  }
  return { items, rest };
}

const anyOf = (list, flags) => new RegExp('\\b(?:' + list.join('|') + ')\\b', flags);

// The words that make a statement an allergy statement.
const STRONG_RE = /\b(?:allergy|allergic|anaphylactic|intolerant|sensitivity|react|reacts|reacted|reacting|reactions?)\b|^(?:he |she )?(?:is|are) (?:still )?to [a-z]/;
const ADJECTIVE_RE = /\b(?:allergic|anaphylactic|intolerant|reacts?|reacted)\b/;
const MAKES_ILL_RE = /^(?:(?:it|this|that|which|something|(?:some|certain|new) (?:foods?|things)) )?(?:makes?|gives?|upsets?) (?:him|her|them|his|child)\b/;
const HARD_REACTION_RE = /\bhives?\b|\bthroat\b.{0,20}\b(?:clos|swel|swol|tight|itch)|\b(?:stops?|stopped|trouble|difficulty|hard time|cannot) breath|\b(?:face|lips?|tongue)\b.{0,12}\b(?:swell|puff)(?:s|ed|ing)?\b|\bswell(?:s|ing)? (?:(?:of|in|his|her|the) )*(?:face|lips?|tongue)\b/;
const FEELS = '(?:gets?|got|makes?|made|him|her|them|feels?|child)';
const SOFT_REACTION_RE = anyOf([
  '(?:when|if) (?:raw|eaten|touched|inhaled|ingested)', 'on contact', 'by (?:touch|contact|ingestion)',
  'sensitive to', 'rash(?:es)?', 'swell(?:s|ed|ing)?', 'swollen', 'itch(?:y|es|ing)?', 'br(?:eak|eaks|oke|eaking) out', 'blister(?:s|ed)?', 'welts?', 'sores?',
  FEELS + ' (?:(?:very|really|so|a little|super) )?(?:sick|ill|hyper|crazy|wild|sneeze|cough|throw up|puke|gag|wheeze|vomit|nauseous|bloated|gassy|itch)',
  'vomit(?:s|ed|ing)?', 'throws? up', 'threw up', 'pukes?', 'migraines?', 'headaches?', 'sneez(?:e|es|ing|y)', 'wheez(?:e|es|ing|y)', 'cough(?:s|ing)?', 'congested',
  'eczema', 'asthma', 'flares?', 'trigger(?:s|ed)?', 'tingl(?:e|es|ing|y)', 'burns?', 'bleed', 'diarrhea', 'cramps?', 'constipated', 'stuffy', '(?:watery|red|puffy) eyes', 'turns? red', 'blotchy', 'bumps', 'puffy', 'runny', 'stuffed up', 'sniffles', 'irritat(?:es?|ed|ion|ing)', '(?:if|when|gets) .{0,15}\\b(?:stung|bitten)', '911',
  'er', 'emergency room', 'infected', 'bad for',
  '(?:tummy|stomach|belly|gut) ?(?:hurts?|aches?|pains?|upset|issues?|problems?|trouble)', 'upsets?', 'hurts?', 'bothers?', 'bothered by', 'dermatitis', 'pass(?:ed|es)? out', 'blows? up', 'hyper',
  'do(?:es)? not (?:agree|sit well)', 'messes with', 'sets? off', 'acts? up', 'outgr[a-z]+', 'issues?', 'problems?', 'trouble with', 'tested positive',
]);
// No food is named, but "swells after eating" is an allergy nobody has found yet.
// (Throwing up after a meal is mostly a stomach bug.)
const AFTER_FOOD_RE = /\b(?:swell[a-z]*|swollen|rash(?:es)?|itch[a-z]*|welts|blotchy|tingl[a-z]+|wheez[a-z]+|br(?:eak|eaks|oke|eaking) out)\b.*\b(?:after|when|whenever|if|from) (?:[a-z]+ ){0,2}(?:eats?|eating|ate|foods?|meals?|snacks?)\b/;
// With Benadryl near it, or right after "no glitter", this is an allergy too.
const SKIN_RE = /\b(?:swell[a-z]*|swollen|rash(?:es)?|itch[a-z]*|welts|hives?|blotchy|bumps|br(?:eak|eaks|oke|eaking) out)\b/;
const CONDITION_ONLY_RE = /\b(?:asthma|eczema)\b/;
// "Eggs are a no", "milk is a big no no", "shrimp is off limits"
const A_NO = '(?:is|are) a (?:[a-z]+ )?no(?: no| go)?(?=$| for\\b| at\\b| with\\b| please\\b)|off (?:the )?(?:limits|table|menu)';
const A_NO_RE = anyOf([A_NO]);
const INSTRUCTION_RE = anyOf([
  'avoid(?:s|ing|ed)?', 'cannot(?! wait| believe| resist| get enough)', '(?:not|never) (?:be )?(?:allowed|able|supposed)', 'unable',
  '(?:not|never) (?:ever |be |to be |to )?(?:eat|eating|have|having|drink|give|giving|given|feed|fed|use|using|let|serve|offer|touch|take|allow|tolerate|consume|put|apply|do|near|around|exposed|share|handle|get(?! along))',
  '(?:keeps?|kept|stay|stays|steer)\\b.{0,20}\\b(?:away|clear|far)', 'free', 'off of', '(?:him|her|them|stay|stays|is|are|was|been|be|completely|totally) off', '^off', 'instead of', A_NO,
  'sneak(?:s|ing)?', 'please watch (?!him|her|them|child|out)', 'not want (?:him|her|them) ?(?:to|having|eating|around|near)?', 'watch (?:out )?for', 'careful (?:with|of|about|around)', 'watch (?:him|her) (?:around|with|near)', 'hold the', 'skip the', 'eliminate', 'not (?:good|safe) for', 'before (?:giving|serving)', '(?:check|read) (?:the |all |every )?(?:labels?|ingredients?)',
]);
// "Call mom if he eats nuts", "tell mom if dairy is served", "check with dad about nuts", "never eats nuts"
const WARNS_STAFF_RE = /\b(?:if|when|before|after|whenever)\b(?: [a-z]+){0,3}? (?:eats?|ate|gets? into|has|have|had|given|served|any|drinks?|around|near|touches|exposed)\b|\b(?:if|before) (?:any |given |there (?:is|are) )?(?:[a-z]+ ){1,3}(?:is |are )?served\b|^(?:please )?(?:check|ask|see|talk|speak|tell|call|text)\b.*\b(?:about|re|before|if)\b|\bnever (?:eats?|gives?|drinks?|has)\b/;
const NO_ITEM_RE = /\b(?:no|without|zero)\b/;
const NOT_ITEM_RE = /^(?:is |are |he is |she is )?not (?:to |the |for )?/;

const DENIED_NOUN = '(?:allergy|allergic|celiac|intolerant|anaphylactic|sensitivity|sensitive|reactions?|react(?:s|ed)?|hives|restrictions?|issues?|problems?|trouble|concerns?|symptoms|bother(?:s|ed)?)';
// "no nut allergy", "not known to be allergic", "denies any food allergy". The
// words that may not stand in between are the ones that start a new thought:
// "no nuts severe allergy", "do not give him milk ... allergy".
const NEW_THOUGHT = 'he|she|it|they|is|has|for|give|gives|eat|eats|feed|drink|use|touch|let|serve|forget|ignore|severe|severely|serious|bad|epipen|stomach|tummy|belly|skin|breathing|please|cannot|avoid|maybe|mild';
const DENIAL_RE = new RegExp('\\b(?:no|not|never|without|zero|denies|deny|denied|neither)\\b(?: (?:any|known|severe|serious|major|bad|real|other))*' +
  `(?: (?!(?:${NEW_THOUGHT})\\b)[a-z0-9]+){0,7}? ${DENIED_NOUN}\\b`);
// "does not swim well egg allergy": after not/never only words like these fit.
const AFTER_NOT = wordSet('have has had having been being am known know aware ever i we doctor');
function deniesAllergy(text) {
  const m = DENIAL_RE.exec(text);
  if (!m) return false;
  const words = m[0].split(' ').slice(1, -1).map(singular);
  return !/^(?:not|never) .*(?:allergy|allergic|intolerant|anaphylactic|reactions?)$/.test(m[0]) || !words.some(w => STOPPER.has(w) && !AFTER_NOT.has(w));
}
const NOT_A_REACTION_RE = /\b(?:do|does|did|has|is|are) (?:not|never) (?:seem to )?(?:bother|make|cause|trigger|upset|affect|(?:give|get)(?: (?:him|her))?(?: a| any)? (?:sick|hives|rash|itchy|headache))/;
const NO_ANSWER_RE = /^(?:he is |she is |is )?allergy free$|\bfree (?:of|from) (?:any |all |known |food )*allergy\b|\ballergy (?:none|no|nil|negative|neg|nope|denied|zero)(?: known| that we know of| at this time)?$|\b(?:allergy|tested|test)\b.*\b(?:negative|neg)\b|\b(?:negative|neg)\b.*\ballergy\b|\b(?:tested|test)\b.*\bclear\b(?! of)|\bclear of (?:any |all |known |food )*allergy\b/;
// "Peanut allergy ruled out" is a no, like a negative test. "Until it is ruled
// out" is not, and neither is a piece that goes on to something else.
const RULED_OUT_RE = /^(.*)\bruled out\b(.*)$/;
const NOT_RULED_OUT_RE = /\b(?:maybe|until|till|unless|if|once|being|be|get|gets|getting|want|hoping|waiting|allergic|reacts?|confirmed|positive)\b/;
function ruledOut(text) {
  const m = RULED_OUT_RE.exec(text);
  if (!m || [NOT_RULED_OUT_RE, HARD_REACTION_RE, SOFT_REACTION_RE, INSTRUCTION_RE].some(re => re.test(text))) return false;
  const names = (part) => findItems(part.split(' ')).items.length > 0;
  return !(names(m[1]) && names(m[2]));
}
const NONE_RE = /^(?:[a-z]+ )?(?:none|nope|nil|no|nothing|never|zero|0|not|negative|neg|nah|neither|zip|zilch|nada)\b|^n$/;

const ALLOWED_RE = /\b(?:ok|okay|fine|alright|tolerates?|allowed|(?:can|may) (?:have|eat|drink|take|tolerate|do|be around|handle)|good (?:with|to go)|passed (?:his|her|the|a))\b/;
const ONLY_PARTLY_RE = /\b(?:only|if|unless|baked|small|little|some|sometimes|long as|cooked|maybe|limited|traces?)\b/;
const CHILD_CLAIMS_RE = /\b(?:he|she|they|child|him|her) (?:(?:will|may|might|always|likes to|tries to|often) )*(?:say|says|tell|tells|claim|claims|insist|insists|swear|swears)\b/;
const WAS_FINE_RE = /\b(?:was|were|used to|could)\b.*\b(?:until|till|before)\b(?! (?:club|bed|dinner|lunch|school|church|games?)\b)/;
const EATS_RE = /\b(?:eats?|ate|drinks?|drank|can have)\b/;
const LIKE_RE = /\b(?:loves?|loved|likes|liked|enjoys?|favou?rites?|fan|adores?|obsessed|into|collects?|collection|plays?|rides?|riding|rode|raises?|hates?|dislikes?|prefers?|wants?|crazy about|picky|scared|afraid|fears?|terrified|cannot (?:wait|resist)|costume|dressed|lovers?|only (?:thing|food) (?:he|she) (?:will )?eats?|draws?|drawing|pretends?)\b|^like to\b|\b(?:not|really|we|they|i|would) like\b/;
const TAKES_MEDICINE_RE = /\b(?:takes?|taking|on|finishing|finished|prescribed|gave|given|had|uses?|using|daily|dose|course)\b/;
// "250mg x10d", "2 puffs prn": a dose is what he takes, not what he reacts to.
const DOSE_RE = /\b\d+ ?(?:mg|ml|mcg|cc|puffs?|tablets?|tabs?|pills?|tsp)\b|\b(?:prn|as needed|(?:once|twice) (?:a |per )?(?:day|daily))\b/;
// "Takes Claritin for allergies", "Benadryl if she has dairy": the medicine is the
// help, not the harm. It must stand before the for/if/when: "hives when he takes
// Benadryl" is the other way round.
const NOT_HELP_RE = /\b(?:no|not|never|cannot|avoid|allergic|react|reacts|reacted)\b/;
const GIVES_RE = /^(?:takes?|taking|gives?|gave|uses?|using|on|needs?|carries|bring|brings)$/;
const HELPS_WITH_RE = /^(?:for|if|when|before|after|around|daily|nightly|every|as|in)$/;
function helpers(items, words) {
  if (NOT_HELP_RE.test(words.join(' '))) return [];
  return items.filter(i => MEDICINES.has(i.token) && words.some((w, k) => k > i.at && HELPS_WITH_RE.test(w)) &&
    (i.tier === 'helper' || words.some((w, k) => k < i.at && GIVES_RE.test(w))));
}
const MEDICINES = new Set(['PENICILLIN', 'AMOXICILLIN', 'SULFA', 'ANTIBIOTICS', 'IBUPROFEN', 'ASPIRIN', GENERIC]);
const ANIMALS = new Set(['CATS', 'DOGS', 'HORSES', 'PETS', 'FISH']);
// An allergy nobody names, beside one that is named: "peanuts and also something
// else", "milk and one other food we forgot", "nuts, others on file". The bare
// ALLERGY prints too. Something that names it ("other nuts") has items and never
// gets here; "other kids", "one more week" and "more info" are not such words.
const MORE_THING = '(?:foods?|things?|stuff|items?|ingredients?|med|meds|medicines?|medications?|drugs?|products?|allergy|ones?)';
const MORE_KIND = '(?:food|drug|med|medicine|medication|environmental|skin|outdoor|known|unknown|unnamed|minor|mild|severe|serious|new|different|possible)';
const MORE_COUNT = '(?:an?|one|two|three|four|five|six|\\d+|some|few|several|many|multiple|various|certain|couple|lots?|bunch|types?|kinds?|sorts?|of|the|any|all)';
const MORE_START = '(?:(?:also|too|so|does|forget|forgot|maybe|possibly|probably|perhaps|likely|even|then|to|with|has|have|is|are|was|be|may|might|could|it|there|theres|he|she|we|i|they|think|thinks|allergic|allergy|sensitive|intolerant|reacts?) )*';
const MORE_END = '(?:$| (?:too|also|as well|maybe|unknown|that|which|we|i|his|her|mom|dad|not|on (?:the |his |her )?(?:file|form|list|paper|card|sheet)|listed)\\b)';
const ONE_MORE_RE = new RegExp(`^${MORE_START}(?:(?:something|what) else\\b|(?:${MORE_COUNT} )*(?:(?:an)?other|more|additional|extra) (?:${MORE_KIND} )*${MORE_THING}\\b(?! (?:with|containing|made)\\b)|(?:${MORE_COUNT} |${MORE_KIND} )*(?:others?|another|more)${MORE_END})`);
// "peanuts and a medicine", "milk and some foods", "eggs and unknown": only inside a list.
const NO_NAME_RE = new RegExp(`^${MORE_START}(?:something|(?:${MORE_COUNT} |${MORE_KIND} )*(?:unknown|some|${MORE_THING}))${MORE_END}`);
const OTHERS_RE = /\b(?:something|else|another|others?|more|several|multiple)\b/;
const JUST_A_REMARK_RE = /^(?:one |an)?(?:other|more|another) things?\b/;       // "One more thing: he is shy"
// "Allergic to several things, mostly peanuts" says there are more than one.
const SEVERAL = `(?:several|many|multiple|various|numerous|lots of|a lot of|a bunch of|a few|two|three|four|five|six|[2-9]) (?:${MORE_KIND} )*`;
const SEVERAL_RE = new RegExp(`\\b${SEVERAL}allergy\\b|\\b(?:allergic|intolerant|sensitive|reacts?|cannot (?:have|eat)|avoids?)(?: to)? ${SEVERAL}(?:foods?|things|medicines|medications|meds)\\b(?! (?:with|that|containing|made)\\b)`);
const AMONG_RE = /\bamong (?:many |some |a few |several )?others?(?=$| (?:foods?|things|allergy)\b)/;

// "4 cows and chickens", "2 dogs": how many there are at home.
const isPet = (i) => i.token !== 'FISH' && ANIMALS.has(i.token);          // "no fish at home" may be about supper
const isAnimal = (i, words) => isPet(i) || /^(?:cow|goat|pig|chicken|turkey|lamb)s?$/.test(words[i.at]);
const COUNTED_RE = /^(?:(?:about|over) )?(?:\d+|one|two|three|four|five|six|several|many|lots of) /;
const FARM_RE = /\b(?:farm|ranch|family of)\b/;

// Somebody else's allergy: "Mom is allergic to cats", "his brother's nut
// allergy". Not: "per mom, allergic to", "mom says he is allergic".
const REL_HEAD_RE = new RegExp(`^(?:(?:his|her|the|their|my|our|older|younger|little|big|baby|[a-z]+s) )*${REL}(?: [a-z]+)?$`);
const REL_HAS_RE = new RegExp(`\\b${REL}\\b((?: [a-z]+){0,3}?) (?:is|are|was|has|have|had|gets?|cannot|reacts?|carries|breaks|avoids?|allergic|allergy|with|does|do|swells?|sneezes|wheezes|itches|intolerant|anaphylactic)\\b`);
const REL_ANY_RE = new RegExp(`\\b${REL}\\b`);
const REPORTS_RE = /\b(?:says?|said|will|told|tells|thinks?|asks?|asked|brings?|bringing|packs?|sends?|picks?|picking|worried|wants?|requests?|reports?|confirmed|noted|noticed|found|discovered|mentioned|knows|provides?|drops?|dropping|coming|allows?|lets?)\b/;
const CHILD_RE = /\b(?:he|she|him|child|kiddo|son|daughter|for her)\b/;
const HOLDER_RE = /\b(?:mom|mother|dad|father|parents?|grandma|grandpa|nana|nanny|teacher|babysitter|aunt|uncle)\b/;

const SAYS = 'says?|said|asks?|asked|tells?|told|requests?|reports?|mentions?|mentioned|noted?|thinks?|please';
const REL_IS_ALLERGIC_RE = new RegExp(`^${REL}(?: (?!(?:he|she|child|${SAYS})\\b)[a-z]+)? (?:is|are|was|has|have) (?:(?:an?|also|both|all|very|really|so|bad|severe|severely|deathly|super|highly) )*(?:allergic|intolerant|anaphylactic|celiac)\\b`);
const REL_IS_FINE_RE = new RegExp(`^${REL}(?: [a-z]+)? (?:is|are) (?:fine|ok|okay|good|healthy)\\b`);       // "his brother is fine Lily has a milk allergy"
const REL_IS_FINE_ANY_RE = new RegExp(`\\b${REL}(?: [a-z]+)? (?:is|are) (?:fine|ok|okay|good|healthy)$`);
const ALSO_CHILD_RE = /\b(?:too|as well|both|all)$/;                                                       // "his brother is allergic too"
// "His cousin is staying with us and she is allergic": a boy's note, so not him.
const OTHER_SHE_RE = new RegExp(`\\bhis (?:[a-z]+ )?${REL}\\b`), OTHER_HE_RE = new RegExp(`\\bher (?:[a-z]+ )?${REL}\\b`);
// (Not when it cannot be that one: "his brother is allergic to milk, she is allergic to eggs".)
const A_MAN_RE = /\b(?:brother|bro|dad|daddy|father|uncle|grandpa|grandfather|papa|husband|nephew|stepdad|stepbrother)\b/, A_WOMAN_RE = /\b(?:sister|sis|mom|mommy|mother|aunt|auntie|grandma|grandmother|nana|granny|wife|niece|stepmom|stepsister)\b/;
const aboutThatRelative = (p, before) => !(/^she\b/.test(p.text) ? A_MAN_RE.test(before.text) && !A_WOMAN_RE.test(before.text) : A_WOMAN_RE.test(before.text) && !A_MAN_RE.test(before.text)) && !REL_IS_FINE_ANY_RE.test(before.text) && before.stance !== 'speaker' && !/^(?:per|from|via) /.test(before.text) && ((/^she is\b/.test(p.text) && OTHER_SHE_RE.test(before.text)) || (/^he is\b/.test(p.text) && OTHER_HE_RE.test(before.text)));

// "Their dog is allergic to chicken"
const PET_HAS_IT_RE = /^(?:(?:and|but|also|because|the|our|his|her) )?(?:their|our|his|her|my|the|family) (?:dog|cat|puppy|kitten|horse|pony|hamster|rabbit|bunny|bird)(?: aname)? (?:(?:is|has been) (?:also |very |really |so )*(?:allergic|intolerant)|has an? (?:[a-z]+ ){0,2}allergy)\b/;
// "Grandpa's EpiPen" is Grandpa's. (Grandma who HAS one may be holding the child's.)
const THEIR_EPIPEN_RE = new RegExp(`^(?:(?:his|her|their|the|my|our) )?${REL}(?<=s)(?<!parents) (?:own )?epipen\\b|\\bepipen (?:is|belongs to) (?:his |her |my )?${REL}(?<=s)$`);
// "I will bring peanut butter cookies for snack": a treat for the others.
const OFFERS_RE = /^(?:(?:hi|hello) )?(?:i|we|mom|dad|grandma) (?:(?:will|can|could|am|are|would|like|love|to|be|happy) )*(?:bring|bringing|brought|send|sending|make|making|bake|baking)\b(?!.*\b(?:own|his|her|him|child|milk)\b).*\b(?:snacks?|treats?|cookies?|cupcakes?|brownies|donuts?|class|party|everyone|kids|share)\b/;

// It is somebody else's only when the note SAYS so: "Mom IS allergic to cats", "Dad HAS a
// nut allergy", "his brother's egg allergy". A grown-up's name with no such verb may just as
// well be who says it, who is called, or who he lives with, and then the allergy is his:
// "Mom allergic to nuts", "Mom no nuts please", "Lives with Grandma allergic to eggs".
const BARE_CUE_RE = /(?:allergic|allergy|intolerant|anaphylactic)$/;
const IS_OR_HAS_RE = /(?:is|are|was|were|has|have|had)$/;
const WHOSE_RE = /\b(?:his|her|their|my|our|the|both) $/;
const SPEAKER_RE = new RegExp(`\\b${GROWN_UP}\\b`);
const GROWN_UP_RE = new RegExp(`^${GROWN_UP}(?!(?<=[a-z]s)(?<!parents) (?:allergy|[a-z]+ allergy))\\b`);
// "Mom Ella is allergic": "Mom: Ella is ...", the colon left out. "Aunt Kim is" is one person.
const MOM_ELLA_RE = new RegExp(`^${GROWN_UP}((?: [a-z]+){1,3}?) (?:is|are|has|have|gets|cannot|reacts|breaks|swells|sneezes|wheezes|itches|must|should|needs|avoids?|carries)\\b`);
function isMomElla(text) {
  const m = MOM_ELLA_RE.exec(text), names = m ? m[1].trim().split(' ') : [];
  return names.length > (/^(?:aunt|uncle)/.test(text) ? 1 : 0) && names.every(w => !isPlainWord(w));
}
const VERY_RE = /ly$|^(?:who|terrible|horrible|awful|nasty|lifelong|real|total|been|be|had|having|always|to|of)$/;
function aboutRelative(text) {
  const m = REL_HAS_RE.exec(text);
  if (!m) return false;
  const before = text.slice(0, m.index), rest = text.slice(m.index), after = rest.slice(m[0].length);
  if (REL_IS_FINE_RE.test(rest)) return false;
  if (/ (?:pays|picks|works|drives|brings|sits|rides|coaches|teaches|helps)\b/.test(m[1])) return false;      // "Grandma pays dues is allergic to dairy"
  if (STRONG_RE.test(before) || SOFT_REACTION_RE.test(before) || INSTRUCTION_RE.test(before)) return false;   // "allergic to nuts like his dad is"
  if (/\b(?:like|same as|per|ask|see|call|tell|says|than)(?: his| her| the)? $/.test(before)) return false;
  // "Lives with Grandma has a nut allergy": his, there is only no full stop.
  if (/\b(?:with|from|via|by|to|for|contact|text|email)(?: his| her| the)? $/.test(before) && !/ who\b/.test(m[1])) return false;
  if (/ avoid$/.test(m[0]) || /^ not (?:give|feed|let|allow|offer|serve|share|use|put)\b/.test(after)) return false;         // "Mom please avoid nuts", "Dad do not give eggs"
  if (BARE_CUE_RE.test(m[0]) && GROWN_UP_RE.test(rest) && !WHOSE_RE.test(before)) return false;
  // "Mom is Kim no nuts please", "Dad is a chef peanut allergy": a new thought began.
  if (IS_OR_HAS_RE.test(m[0]) && newThoughtBefore(after)) return false;
  if (isMomElla(rest)) return false;
  // A grown-up who asks, worries, manages or tests: "Mom has concerns about eggs", "Mom never
  // gives milk", "Dad does pickup nut allergy". It is the grown-up's own only when said so.
  if (GROWN_UP_RE.test(rest) && !/ who\b/.test(m[0]) && !isTheirOwn(m[0], after, WHOSE_RE.test(before))) return false;
  // "Has a brother peanut allergy", "New baby sister nut allergy": the brother is only mentioned.
  if (/ (?:allergy|allergic|intolerant|anaphylactic)$/.test(m[0]) && !SIBLING_HEAD_RE.test(before)) return false;
  // "... and so is Ben", "... as is Ben", "... she is"
  if (endsWithChildToo(after)) return false;
  // "My mom is allergic to penicillin ... she is picking up": hers, whoever comes next.
  if (/\b(?:like|same as|as is|as does|so is|so does) (?:he|she|him|her|child)\b/.test(rest)) return false;
  if (REL_IS_ALLERGIC_RE.test(rest)) return !ALSO_CHILD_RE.test(text);
  if (REPORTS_RE.test(text.slice(m.index, m.index + m[0].length + 12)) || CHILD_RE.test(rest)) return false;
  return !ALSO_CHILD_RE.test(text);
}
// After "Mom is", "Mom has", "Mom cannot": does the note say that Mom is the one?
function isTheirOwn(upTo, after, his) {
  const words = upTo.split(' '), verb = words.pop();
  // "Mom has a nut allergy plan on file", "Dad has peanut allergy medicine": the child's
  if (/^ha(?:s|ve|d)$/.test(verb) && FOR_THE_CHILD_RE.test(after)) return false;
  // "His mom allergic to eggs", but "his mom works here egg allergy"
  if (/^(?:allergic|allergy|intolerant|anaphylactic)$/.test(verb)) return his && !words.slice(1).some(w => STOPPER.has(singular(w)));
  if (/^ (?:to|the same|same|(?:an? |the |his |her )?(?:epipen|inhaler) for)\b/.test(after)) return false;
  if (/^(?:for|of|about|with) (?:him|her|his|them|their|child)\b|\b(?:him|for (?:him|her|his|child))\b/.test(after)) return false;
  if (verb === 'cannot') return /^ (?:have|eat|drink|do|be|tolerate|take|touch|stand)\b/.test(after) && !/^ be reached\b/.test(after);
  if (/^(?:is|are|was|has|have|had)$/.test(verb)) {
    if (/\b(?:avoiding|avoided|avoid|eliminated|removed|cut|taken|took|given|gives?|suspects?|concerns?|concerned|worried|strict|careful|form|list|paperwork|note|call|tested|testing|benadryl|info|questions?|problem with)\b/.test(after)) return false;
    return !newThoughtBefore(after);
  }
  return /^(?:gets?|reacts?|carries|breaks|swells?|sneezes|wheezes|itches)$/.test(verb) && !/^ (?:a |the |him |her )?(?:call|text|message|note)\b/.test(after);
}
const FOR_THE_CHILD_RE = /\ballergy (?:action )?(?:medicines?|meds?|medications?|pills?|plans?|instructions?|kids?|child|letters?|forms?|info|lists?|cards?|kit|bag|worries|supplies|snacks?|papers?|paperwork|notes?)\b|\bfree (?:snacks?|foods?|treats?|lunch|kid|child)\b/;
const SIBLING_HEAD_RE = new RegExp(`(?:^|\\b(?:and|but|because|also|that|the one) )(?:(?:my|our|his|her|their|the|both|all|${AGED}|half) )*$|\\b(?:his|her|their|my|our) (?:${AGED} )?$`);

// "Ella is too", "so does he", "same with Ben", "he might be", "watch him": the child has it as well.
const WHO = '(?:he|she|him|her|child|they|both|either|[a-z]+)';
const HAS_IT = '(?:does|do|is|has|have|are|it|may|might|could|will|probably|be|maybe|likely|also|get|been|one|the same|being tested|getting tested)';
const TOO_RES = [`(?:and )?so (?:does|is|has|do|are|will|did|might|may|could) (${WHO})`, `(?:the )?same (?:for|with|goes for|as) (${WHO})`, `as (?:is|does) (${WHO})`, `like (${WHO})`,
  `(${WHO})(?: ${HAS_IT})* (?:too|as well|also)`, `(${WHO})(?: ${HAS_IT})+`, `(?:watch|check|unsure about|maybe|also|assume|suspect|test) (${WHO})(?: (?:too|also|as well|is))*`,
  `(${WHO}) (?:has |have |is )?(?:not (?:been )?tested|maybe)(?: yet)?`];
const TOO_WHOLE = TOO_RES.map(x => new RegExp(`^(?:(?:we|i|mom|dad|doctor) )?(?:(?:think|thinks|suspect|believe|assume|guess|maybe|probably|and|but) )*${x}$`));
const TOO_AT_END = TOO_RES.slice(0, 6).map((x, k) => new RegExp(` ${x}$`));
const isChildName = (w) => /^(?:he|she|him|her|child|they|both|either)$/.test(w) || isName(w);
const noThanks = (text) => text.replace(/ (?:please|thanks|thank you|probably|maybe|i think)$/, '');
// "The kids do too": the child is one of them.
const THE_KIDS_RE = /\b(?:(?:all|both|of|the|my|our|their|these|two|three|four) )*(?:kids|children|boys|girls|twins)\b/g;
// Few words, none of them about anything else, and one that shares or doubts: "ditto", "keep an
// eye on Ella", "waiting on test for Ella", "his is severe", "runs in the family".
const SHARING = new Set('ditto likewise worried concerned nervous call separate passed runs eye careful watch test tests tested testing waiting maybe might may could possibly probably likely both too also same worse severe severely unsure give serve feed send risk treat safe assume avoid'.split(' '));
const SHARING_WORDS = new Set([...SHARING, ...('so and but please thanks we i think is are be was has have had it that this them these those any any all her him he she child they his hers to of for with on out in an the our your one same more less mild bad does did as allergic at all better than sorry never always just only soon been being eats eat any snacks food keep if yet sure about around near until know checking doctor do not down family get gets getting results pending as well either').split(' ')]);
const NOT_SHARED_RE = /\bnot (?:him|her|he|she|child|they|them)\b|\b(?:is|are|has|have|does|was) not (?!tested|been|sure|know|to )|\bnot (?:have|has|allergic|too|as|so|bad|severe|worse|same)\b|\b(?:may|might|could) (?:have|give|send) (?!it\b|too\b)|^(?:he|she|it|they) (?:is|was|has) (?:very |so )?(?:bad|careful)$/;
function isShared({ text, links }) {
  if (/^(?:his|hers) (?:is|are) (?:[a-z]+ )?(?:mild|worse|bad|severe|serious|less|moderate)\b/.test(text)) return true;             // "Dad has a shrimp allergy, his is mild"
  if (/^(?:please )?(?:none|no) for [a-z]+(?: please)?$/.test(text)) return links.has('so') || /please/.test(text);
  const words = text.split(' '), names = words.filter(w => !SHARING_WORDS.has(w));
  // One name at most, and nobody else beside it: "she may be late", "his coat" are no names.
  if (names.length > 1 || (names.length && (/\b(?:he|she|him|child|they|his|her) (?!too\b)/.test(text) || /^(?:negative|clear|late|early|home|here)$/.test(names[0])))) return false;
  if (/\bruns\b(?! in\b)/.test(text)) return false;
  return words.length < 12 && !NOT_SHARED_RE.test(text) && words.some(w => SHARING.has(w)) && words.every(w => SHARING_WORDS.has(w) || isName(w)) &&
    (!words.some(w => /^(?:give|serve|feed|send)$/.test(w)) || /\bnot (?:give|serve|feed|send)\b/.test(text));
}
const whoHasItToo = (said) => { const text = noThanks(said).replace(THE_KIDS_RE, 'they'); for (const re of TOO_WHOLE) { const m = re.exec(text); if (m && isChildName(m[1])) return m[1]; } return ''; };
const endsWithChildToo = (text) => TOO_AT_END.some(re => { const m = re.exec(noThanks(text)); return !!m && isChildName(m[1]); });

// "Mom allergic to nuts", "Mom Beth is allergic to nuts" (his mom Beth, or "Mom: Beth is ...")
const MOM_THING_RE = new RegExp(`^${GROWN_UP}(?<!(?<!parent)s) (.+)$`);
function isMomThing(p) {
  const m = MOM_THING_RE.exec(p.text), { items, words } = p;
  return !!m && !THEIR_LIFE_RE.test(p.text) && p.unknown.length < 2 && items.some(i => i.tier === 'alone' || (i.tier === 'cued' && !ANIMALS.has(i.token))) && items[0].at === 1 + p.unknown.length &&
    items[items.length - 1].end === words.length && !isSomebody({ words: m[1].split(' ') }) && !isSomebody({ words: words.slice(-1) });
}
const maybeTheirs = (text) => {
  const m = REL_HAS_RE.exec(text);
  return !!m && !m.index && ((BARE_CUE_RE.test(m[0]) && GROWN_UP_RE.test(text)) || isMomElla(text));
};
// Do words that say nothing about an allergy stand between "Mom is" and the allergy?
function newThoughtBefore(after) {
  const words = after.trim().split(' ');
  for (let k = 0; k < words.length; k++) {
    if (isCue(words.slice(0, k + 1).join(' '))) return false;
    if (!FILLER.has(singular(words[k])) && !PHRASES.has(singular(words[k])) && !VERY_RE.test(words[k])) return true;
  }
  return false;
}
const isCue = (text) => [STRONG_RE, HARD_REACTION_RE, SOFT_REACTION_RE, INSTRUCTION_RE].some(re => re.test(text)) || /\bceliac\b/.test(text);

// STANCE, what kind of statement a piece is:
//   'denied'    no nut allergy, not allergic to milk, none, eggs don't bother him
//   'not'       not eggs, egg no (a denial or an instruction: read() decides)
//   'relative'  Mom is allergic to cats
//   'speaker'   "Mom:", "Dad -", who says it or who to call: what follows is about him
//   'warn'      an allergy, a reaction, an instruction to keep it away, an EpiPen
//   'allowed'   shrimp is fine
//   'eats'      eats everything, can have butter ("except" after it is a warning)
//   'like'      loves horses, hates mustard, scared of bees
//   'medicine'  takes ibuprofen for headaches
//   'label'     "Contact:", "School:" (the next words are a name)
//   'item'      nothing but allergens and filler: "eggs", "severe peanut"
//   'other'     anything else: "picks up at 7", "has a dog"
const STUNG_BY_RE = /\b(?:wasps?|hornets?|yellow ?jackets?|(?:fire )?ants?|jelly ?fish|scorpions?)\b/;
function describe(p) {
  const { text, words } = p;
  const { items: found, rest } = findItems(words);
  // "Sesame seeds on hamburger buns", "nuts in the chocolate": the second is only where.
  const first = found.find(i => i.tier !== 'helper');
  const isWhere = (i) => first && i.at > first.at && /\b(?:on|in|at)(?: (?:the|a|an|his|her|some))?$/.test(words.slice(Math.max(0, i.at - 2), i.at).join(' '));
  const all = found.filter(i => i.tier === 'alone' || i.tier === 'instead' || i.token === 'SEASONAL' || !isWhere(i));
  const meaning = rest.filter(w => !/^\d/.test(w)).map(singular);
  p.help = helpers(all, words);
  // "Stung by a yellow jacket" is not a bee.
  const stungBy = STUNG_BY_RE.test(text);
  const items = all.filter(i => !p.help.includes(i) && !(stungBy && /^(?:stung|stings?|stingers?)$/.test(words.slice(i.at, i.end).join(' '))));
  p.items = items;
  p.isStatement = meaning.some(w => STOPPER.has(w));
  p.unknown = meaning.filter(w => !FILLER.has(w) && !STOPPER.has(w));
  p.strong = STRONG_RE.test(text);
  p.hard = HARD_REACTION_RE.test(text);
  // "Zyrtec for cats", "Benadryl if she has dairy" are about a reaction.
  p.soft = SOFT_REACTION_RE.test(text) || (items.length > 0 && (p.help.some(i => i.tier === 'helper') || /\binhaler (?:for|around|near)\b/.test(text)));
  p.device = /\bepipen\b/.test(text) && !/\b(?:no|not|never|without)\b(?: [a-z]+){0,3} epipen\b/.test(text);
  p.instruction = INSTRUCTION_RE.test(text) || (items.some(i => i.tier === 'alone' || !ANIMALS.has(i.token)) && WARNS_STAFF_RE.test(text)) || (items.length > 0 && NO_ITEM_RE.test(text));
  p.saysNo = deniesAllergy(text) || ruledOut(text) || NOT_A_REACTION_RE.test(text) || (NO_ANSWER_RE.test(text) && !/\bpositive\b/.test(text));   // "positive for nuts, negative for egg" in one breath
  p.none = !p.saysNo && NONE_RE.test(text) && !items.length && !p.strong && !p.hard && !p.instruction && !p.device;
  p.stance = stanceOf(p);
  if (p.stance === 'warn') p.items = items.filter(i => i.tier !== 'instead');
  if (p.after.has(':') && MEDICINE_HEADING_RE.test(text)) p.stance = 'medicine';
  if (p.after.has(':') && LIKE_HEADING_RE.test(text)) p.stance = 'like';
  if ((p.after.has(':') || p.after.has('-')) && LABEL_RE.test(text)) p.stance = 'label';
}

function stanceOf(p) {
  const { text, items } = p;
  const named = items.length > 0;
  if (p.saysNo || p.none) return 'denied';

  const cue = p.strong || p.hard || p.soft || p.instruction || p.device || /\bceliac\b/.test(text);
  if (PET_HAS_IT_RE.test(text) || (THEIR_EPIPEN_RE.test(text) && !CHILD_RE.test(text))) return 'relative';
  if (cue && aboutRelative(text)) {
    // Mom HOLDING an EpiPen is very likely holding the child's.
    const holdsIt = p.device && !p.strong && !p.soft && HOLDER_RE.test(text) && !/\bown\b/.test(text);
    if (!holdsIt) return 'relative';
  }
  if (named && !p.strong && ((NOT_ITEM_RE.test(text) && !INSTRUCTION_RE.test(text)) || (/ (?:no|not)$/.test(text) && !A_NO_RE.test(text)))) return 'not';
  // "No dogs at home", "does not have a cat": about the home, not an instruction.
  if (named && p.instruction && !p.strong && !p.soft && items.every(i => ANIMALS.has(i.token)) &&
      /\b(?:home|house)\b|\bdo(?:es)? not have (?:(?:a|any) |(?!fish))/.test(text) && !/\b(?:cannot|around|near)\b/.test(text)) return 'other';
  // "The dog barks a lot", "our cat sleeps in his bed": one animal, at home.
  if (!cue && named && /^(?:the|his|her|our|my|their) /.test(text) && (p.isStatement || p.unknown.length) &&
      items.every(i => ANIMALS.has(i.token) || i.tier === 'listed')) return 'other';
  if (!cue && named && COUNTED_RE.test(text) && items.every(i => isAnimal(i, p.words))) return 'other';
  if (cue && (named || !(p.soft && CONDITION_ONLY_RE.test(text) && !p.strong && !p.hard && !p.instruction))) return 'warn';
  if (OFFERS_RE.test(text)) return 'like';
  // "He'll tell you he can have nuts", "he was ok with nuts before": he says so, and it is over
  if (named && (CHILD_CLAIMS_RE.test(text) || WAS_FINE_RE.test(text)) && (ALLOWED_RE.test(text) || EATS_RE.test(text))) return 'warn';
  if (ALLOWED_RE.test(text)) {
    if (named && (ONLY_PARTLY_RE.test(text) || /\b(?:not|never)\b/.test(text))) return 'warn';   // "eggs ok if baked", "nuts are not ok"
    return EATS_RE.test(text) ? 'eats' : 'allowed';
  }
  if (LIKE_RE.test(text)) return 'like';
  if (EATS_RE.test(text) && !/\bonly\b/.test(text)) return 'eats';
  if (named && items.every(i => MEDICINES.has(i.token)) && (TAKES_MEDICINE_RE.test(text) || DOSE_RE.test(text))) return 'medicine';
  if (!named && REL_HEAD_RE.test(text) && (p.after.has(':') || p.after.has('-'))) return SPEAKER_RE.test(text) ? 'speaker' : 'relative';
  // "Mom nuts and eggs", the colon left out.
  if (named && isMomThing(p)) return 'item';
  if (named && !p.isStatement && (!p.unknown.length || (p.unknown.length <= 2 && items[0].at <= 1))) return 'item';
  return 'other';
}

// == Step 4: read the pieces in order ========================================
const NO_AFTER_RE = /^(?:[a-z]+ ){1,3}no$/;
const HEADING_LINKS = [':', '?', '-', '(', '\n', '='];

// Answers on a form: "Peanuts: yes. Eggs: no", "Nut allergy: NO", "Coconut - ok".
// A plain "Chocolate - NO" is an order to keep it away, so without an allergy
// word a "no" is an answer only when something else was answered "yes".
function readAnswers(pieces) {
  const answers = pieces.map((p, i) => {
    if (!p.items.length) return '';
    const next = pieces[i + 1];
    if (next && ANSWER_RE.test(next.text) && HEADING_LINKS.some(m => m !== '\n' && p.after.has(m))) return next.text;
    return /^[a-z ]+ yes$/.test(p.text) ? 'yes' : '';
  });
  // Not where the question is what he may eat: "Can he have milk? Yes. Nuts: no".
  const isForm = answers.some(a => /^y/.test(a)) && (pieces.some((p, i) => p.strong || (/^[yn]/.test(answers[i]) && !/ (?:yes|no)$/.test(p.text)))) &&   // "Eggs yes, milk no" may be what he can have
    !pieces.some(p => p.stance !== 'warn' && /\b(?:can|may|allowed|eats?|drinks?|ok|okay|fine)\b/.test(p.text));
  pieces.forEach((p, i) => {
    const answer = answers[i], next = pieces[i + 1];
    if (/^n/.test(answer)) {
      if (p.strong && p.stance === 'warn' && !p.device) p.stance = 'denied';                       // "Nut allergy: NO"
      else if (isForm && p.stance === 'item') p.stance = 'denied';
      else if (['item', 'allowed', 'eats'].includes(p.stance)) p.stance = 'warn';                  // "Can have nuts? No"
    } else if (/ok|fine/.test(answer) && p.stance === 'item') p.stance = 'allowed';
    if (isForm && p.stance === 'not' && / no$/.test(p.text)) p.stance = 'denied';                  // "peanuts no, eggs yes"
    // "Peanut butter sandwich every day, loves it", "Horses (rides on weekends)"
    p.liked = p.items.length > 0 && ['item', 'other'].includes(p.stance) && !!next && !next.newSentence && next.stance === 'like' && !next.items.length &&
      (LIKES_IT_RE.test(next.text) || (RIDES_RE.test(next.text) && p.items.every(k => ANIMALS.has(k.token))));
  });
}
const ANSWER_RE = /^(?:yes|y|no|n|none|negative|(?:is )?(?:ok|okay|fine))$/;
const CHILDS_PEN_RE = /\b(?:in|with|at) (?:(?:his|her|the|child|[a-z]+s) )?(?:bag|backpack|purse|cubby|office|desk|pocket|him|her|child)\b/;
const NO_PEN_RE = /^(?:none|no|nope|n|not|never|nil|nothing)(?: (?:needed|required|necessary|prescribed|at this time|yet|known|one|longer))*$/;
const ABOUT_ALLERGY_RE = /\b(?:allergy|allergic|known|foods?|drugs?|others?|else|issues?|problems?|concerns?|restrictions?)\b/;
const HOBBY_RE = /\b(?:soccer|baseball|basketball|football|hockey|softball|gymnastics|dance|karate|swimming|music|singing|drawing|reading|legos?|trains?|trucks|dinosaurs?|art|sports|games|books|minecraft|awana|church|dogs?|cats?|horses?|animals)$/;
const LIKES_IT_RE = /^(?:(?:he|she|really|just) )*(?:loves?|likes?|enjoys?|eats) (?:it|them|those|these)(?: (?:so much|a lot|every day))?$/;
const RIDES_RE = /^(?:(?:he|she) )?(?:rides?|raises?|draws?|collects?)(?: (?:on|at|in|every) .*)?$/;

const leadIn = (words) => { let k = 0; while (k < words.length && FILLER.has(singular(words[k])) && !PHRASES.has(singular(words[k]))) k++; return k; };
const joined = (p) => !p.newSentence && !['but', 'EXCEPT', '~', 'because', '-', 'so'].some(m => p.links.has(m));

// "Mom: nut allergy" can be read two ways: Mom says it about him, or it is Mom's own. So
// it is his, unless the note keeps a list of who has what ("Dad: eggs. Child: none", "mom -
// eggs, him - nuts") or says that he has nothing ("Mom: nut allergy, he does not").
// "Mom allergic to nuts", with no "is", is the same, and there his own allergy in the next
// sentence settles it too: "Mom allergic to nuts. Eggs."
const CHILD_HEAD_RE = /^(?:(?:my|our) )?(?:him|her|he|she|child|son|daughter|kiddo|student)$/;
const NOT_A_NAME_RE = /^(?:diet|diagnos[ei]s|symptoms?|comments?|remarks?|triggers?|causes?|treatments?|details?|plan|action|care|medical|primary|secondary|dietary|special|needs?|instructions?|severity|proven|results?|foods?|class|room|update)$/;
function settleSpeakers(pieces) {
  pieces.forEach((p, i) => {
    const heading = p.stance === 'speaker';
    if (!heading && !(p.stance === 'warn' && maybeTheirs(p.text))) return;
    const theirs = pieces.some((q, k) => {
      if (k === i) return false;
      const next = pieces[k + 1], fine = HE_IS_FINE_RE.test(q.text) && !q.items.length;
      if (next && next !== p && (q.after.has(':') || q.after.has('-'))) {
        if (CHILD_HEAD_RE.test(q.text)) return next.items.length > 0 || next.strong || next.stance === 'denied';
        if (q.words.length === 1 && q.unknown.length && !NOT_A_NAME_RE.test(q.text)) return next.stance === 'warn' && next.strong && next.items.length > 0;
      }
      if (HE_HAS_NOT_RE.test(q.text) && !q.items.length) return true;
      if (heading) return fine && k > i && !pieces.slice(i + 1, k + 1).some(r => r.newSentence);
      if (fine) return true;
      return k > i && q.items.length > 0 && !/^(?:also|too|no|avoid|keep)\b/.test(q.text) && ((q.newSentence && (q.stance === 'item' || q.stance === 'warn')) || (q.stance === 'warn' && CHILD_RE.test(q.text)));
    });
    if (theirs) p.stance = 'relative';
  });
}

// Some lists have more words at the END, so look ahead for them:
//   "No peanut, egg or milk allergies"        all of them are denied
//   "Cats and dogs are his favorite animals"  both are likes
//   "No dairy or eggs allowed", "cannot have shrimp or corn at school"
//                                             the last one is kept away like the first
//   "Loves trains, nut and egg allergy"       the allergy is both of them
//   "Not allergic to kiwi, nuts and eggs she is"
function shareEndings(pieces) {
  pieces.forEach((first, i) => {
    shareOwner(pieces, i);
    shareBack(pieces, i);
    const startsNo = /^(?:[a-z]+ ){0,3}?(?:no|not|denies|without)\b/.test(first.text) && !first.strong && !first.saysNo;
    const keepsAway = first.stance === 'warn' && first.instruction && first.items.length > 0;
    if (!startsNo && !keepsAway && first.stance !== 'item') return;
    let j = i + 1;
    while (j < pieces.length && j - i < 15 && joined(pieces[j]) && !pieces[j].strong &&
      (pieces[j].stance === 'item' || (pieces[j].stance === 'other' && !pieces[j].isStatement))) j++;
    const last = pieces[j];
    if (!last || !joined(last)) return;
    if (keepsAway && endsKeepAway(last, startsNo && !/\ballowed\b/.test(first.text))) { last.stance = 'warn'; return; }
    const run = pieces.slice(i, j + 1);
    if (startsNo) {
      const named = run.slice(0, -1).some(p => p.items.length);
      const either = last.links.has('or') || last.links.has('/');
      // "no nuts or milk, severe allergy" is an instruction and its reason.
      const ends = /^(?!severe |bad |mild |serious )(?:[a-z0-9]+ )*(?:allergy|intolerant|sensitivity|restrictions?|issues?|problems?)\b/.test(last.text) &&
        (last.words.length > 1 || either) && !last.saysNo && !/\b(?:no|he|she|has|is)\b/.test(last.text);
      // "No meds, bee allergy" is two things.
      if (ends && !(!first.items.length && first.unknown.length + first.words.filter(w => STOPPER.has(singular(w))).length && !ABOUT_ALLERGY_RE.test(first.text) && NOT_HEALTH_RE.test(first.text)) && (either || (!named && !last.items.length))) for (const p of run) { p.stance = 'denied'; p.none = !named; }
    } else if (!keepsAway && last.items.length && last.items[0].at <= 1 && (last.links.has('and') || last.links.has('or')) &&
               !['warn', 'item', 'not'].includes(last.stance)) {
      for (const p of run) p.stance = last.stance;
    }
  });
}

// "No photos, milk or nut allergy": the first "no" is about the photos.
const NOT_HEALTH_RE = /\b(?:photos?|pictures?|facebook|siblings?|brothers?|sisters?|fault|meds|medicines?|medications?|epipen|inhaler|phone|calls?|homework|swim|candy|cookies?|pizza|snacks?|dues|custody|church|glasses|baptized|book|shirt|uniform|handbook|visitors?|pickup|sports|games?)\b/;
const THESE_ARE_ALLERGIES_RE = /\b(?:allergy|allergic|intolerant|sensitivity|free)$|\b(?:makes?|gives?|causes?|upsets?|bothers?|hurts?|triggers?|sends? (?:him|her) to)\b/;
const SHE_IS_RE = / (?:yes|(?:he|she) is)$/;
function shareBack(pieces, i) {
  const p = pieces[i], sheIs = SHE_IS_RE.test(p.text);
  if (!p.items.length || p.items[0].at !== leadIn(p.words) || !(sheIs || (p.stance === 'warn' && THESE_ARE_ALLERGIES_RE.test(p.text)))) return;
  // With only a comma ("loves soccer, soy, egg allergy") the food before it is most likely
  // an allergy too, and a pet is not.
  const only = !sheIs && !['and', 'or', '/'].some(m => p.links.has(m));
  for (let k = i; k > 0 && joined(pieces[k]) && !(sheIs && pieces[k].links.has('or')); k--) {
    const q = pieces[k - 1];
    if (q.stance !== 'item') {
      // "loves trains nut and egg allergy", "has a dog soy and egg allergy", "has a dog and cat allergy"
      if (!only && !sheIs && q.items.length && q.items[q.items.length - 1].end === q.words.length) q.endsSure = q.items.concat(p.items).every(isPet) && /^(?!an? )/.test(p.text) ? 'all' : true;
      return;
    }
    if (only) q.likely = !q.items.some(isPet);
    else q.sure = true;
  }
}

// "Sister has peanut, egg and dairy allergies": all three are hers.
// "No dogs, cats or birds at home": none of them is there.
const REL_HAS_LIST_RE = new RegExp(`^(?:(?:his|her|the|their|my|our|older|younger|little|big|baby) )*${REL}(?: (?!(?:${SAYS})\\b)[a-z]+)? (?:has|have|had|with)\\b`);
function shareOwner(pieces, i) {
  const first = pieces[i];
  const pets = (p) => p.items.length > 0 && p.items.every(isPet);
  const hers = first.items.length ? first.stance === 'other' && REL_HAS_LIST_RE.test(first.text) && !CHILD_RE.test(first.text) && !isMomElla(first.text) && !(i && pieces[i - 1].stance === 'label')
    : first.stance === 'relative' && first.after.has(':');
  const noPets = pets(first) && /^(?:(?:we|has|have|do|does) )*(?:no|not have)\b/.test(first.text) && first.items[first.items.length - 1].end === first.words.length && !first.soft && !first.strong;
  if (!hers && !noPets) return;
  let j = i + 1;
  while (j < pieces.length && j - i < 15 && joined(pieces[j]) && pieces[j].stance === 'item') j++;
  const last = pieces[j];
  if (!last || !joined(last) || !last.items.length) return;
  const run = pieces.slice(i, j + 1);
  if (hers && last.stance === 'warn' && /\b(?:allergy|allergic|intolerant|sensitivity)$/.test(last.text) && !CHILD_RE.test(last.text) && !namesAChild(last) &&
      (!pets(first) || last.links.has('and'))) for (const p of run) p.stance = 'relative';
  const why = pieces[j + 1];
  if (noPets && !last.strong && !last.soft && AT_HOME_RE.test(last.text) && !(why && why.strong && why.stance === 'warn' && !why.items.length)) for (const p of run) if (pets(p)) p.stance = 'other';
}

function endsKeepAway(last, startsNo) {
  if (!last.items.length || last.items[0].at !== leadIn(last.words) || !['allowed', 'eats', 'medicine', 'other'].includes(last.stance)) return false;
  const animals = last.items.every(i => ANIMALS.has(i.token));
  if (last.links.has('or') || last.links.has('/')) return !(animals && AT_HOME_RE.test(last.text));
  if (last.stance === 'allowed') return startsNo && /\ballowed$/.test(last.text) && !/\b(?:is|are)\b/.test(last.text);
  return last.stance === 'other' && !animals && /^(?:at|in|on|during)$/.test(last.words[last.items[0].end]);
}

// Things only the pieces around can tell.
function lookAround(pieces) {
  const petsAtHome = pieces.some(p => p.stance === 'other' && AT_HOME_RE.test(p.text) && p.items.some(i => ANIMALS.has(i.token)));
  pieces.forEach((p, i) => {
    const next = pieces.slice(i + 1, i + 3);
    // "We eat gluten free because of me", "... but she can eat anything": the house, not the child.
    if (p.stance === 'warn' && !p.strong && !p.hard && !p.soft && HOUSEHOLD_RE.test(p.text) && !CHILD_RE.test(p.text) &&
        !/\b(?:needs?|please|asks?|wants?)\b/.test(p.text) && !next.some(q => /^(?:him|her|he|she)$/.test(q.text)) &&
        (next.some(q => EATS_ANYTHING_RE.test(q.text)) || (next[0] && next[0].links.has('because') && (/^(?:me|i)\b/.test(next[0].text) || next[0].stance === 'relative' || REL_HEAD_RE.test(next[0].text))))) p.stance = 'relative';
    // "Stung by a bee, cried, but was fine", "bitten by a spider, no allergy"
    if (p.stance === 'item' && /\b(?:stung|bitten)\b/.test(p.text) && !next.some(q => q.stance === 'warn') &&
        next.some(q => (q.stance === 'denied' || q.stance === 'allowed') && !q.items.length && /\b(?:allergy|allergic|reactions?|fine|ok|okay)\b/.test(q.text))) p.stance = 'other';
    // "Takes Zyrtec because of the cat" is an allergy of whoever takes it.
    if (next[0] && next[0].links.has('because') && next[0].items.length && ['other', 'item', 'like'].includes(next[0].stance) && ALLERGY_PILL_RE.test(p.text) && p.stance !== 'denied') {
      if (p.stance === 'item' && p.items.every(k => k.tier === 'helper')) p.stance = 'medicine';
      if (REL_TAKES_RE.test(p.text)) next[0].stance = 'relative';
      else { next[0].stance = 'warn'; next[0].soft = true; }
    }
    // "Won't eat tomatoes, just picky", "no eggs, he doesn't like them"
    const own = OWN_CHOICE_RE.test(p.text) && !/\bcannot\b/.test(p.text);
    if ((p.stance === 'warn' || (own && p.stance === 'item')) && p.items.length && !p.strong && !p.hard && !p.soft && !p.device) {
      const why = next[0] && !next[0].items.length ? next[0] : null;
      const picky = why && why.stance === 'like' && PICKY_RE.test(why.text);
      const pickyBefore = i > 0 && !p.newSentence && !pieces[i - 1].items.length && /\bpicky\b/.test(pieces[i - 1].text);
      if (own ? picky || pickyBefore || (why && why.saysNo && !/\b(?:other|else)\b/.test(why.text)) : picky && !why.newSentence && ASKED_RE.test(p.text) && JUST_PICKY_RE.test(why.text)) p.stance = 'like';
    }
    // "Dog at home: Biscuit. Cat: Mittens"
    if (petsAtHome && p.stance === 'item' && p.after.has(':') && p.items.every(k => ANIMALS.has(k.token)) && next[0] && next[0].stance === 'other' && next[0].unknown.length === next[0].words.length) p.stance = 'other';
  });
}
const ALLERGY_PILL_RE = /\b(?:benadryl|diphenhydramine|zyrtec|claritin|allegra|singulair|allergy (?:pills?|meds?|medicines?|medication|shots?))\b/;
const REL_TAKES_RE = new RegExp(`\\b${REL}(?: [a-z]+)? (?:takes?|taking|uses?|needs?|is on)\\b`);
const OWN_CHOICE_RE = /\b(?:will|does) not (?:eat|drink|touch|take|have)\b|\brefuses?\b/;
const ASKED_RE = /^(?:please )?(?:no|do not)\b/;
const PICKY_RE = /\b(?:picky|hates?|dislikes?|not like)\b/;
const JUST_PICKY_RE = /\bjust\b.*\bpicky\b|\b(?:hates?|dislikes?|not like) (?:it|them|that|those)\b/;
const THEIR_LIFE_RE = /\b(?:works?|working|worked|drives?|owns?|teach(?:es)?|runs?|keeps?|sells?|farms?|farmer|trucks?|stores?|loves?|likes?|makes?|cooks?|bakes?|baking|raises?|grows?|brings?|bringing|factory|company|shop|plant|has (?:an? |the )?(?:dog|cat|horse|bird|pet|garden|bakery)s?|is (?:an?|the)|who|named?|eats?|ha(?:s|ve) (?:[a-z]+ )?hay fever)\b/;
const NEXT_THING_RE = new RegExp(`\\b(?:with (?:his |her |the )?${REL}|${REL} is (?:an? )?[a-z]+) [a-z]+$`);     // "Lives with Grandma eggs", "Dad is a chef eggs"
const TOLD_BY_RE = new RegExp(`^(?:[a-z]+ )?(?:per|from|via|by|to|call|text|ask|see|contact) (?:his |her |the )?${GROWN_UP}\\b`);     // "Per mom nuts", "note from dad eggs"
const AT_HOME_RE = /\b(?:home|house)\b/;
const HOUSEHOLD_RE = /\b(?:we|our|house|home|household|family)\b/;
const EATS_ANYTHING_RE = /\b(?:eats?|have) (?:anything|everything|whatever)(?=$| (?:he|she|they|at|in|here|there|when|is)\b)/;

// "Medications: Zyrtec", "Pets: dog, cat": headings that explain what follows.
const MEDICINE_HEADING_RE = /^(?:(?:current|daily) )?(?:meds?|medicines?|medications?|prescriptions?)$/;
const LIKE_HEADING_RE = /^(?:(?:his|her|our) )?(?:pets?|animals|interests?|hobby|hobbies|favou?rites?(?: [a-z]+)?|activities|sports|fears?)(?: at home)?$/;
const LABEL_RE = /^(?:[a-z]+ )?(?:contacts?|names?|church|school|address|pickup|pick up|teacher|leader|coach|team|club|street|city|birthday)$/;
const JOKE_RE = /\b(?:jk|j k|kidding|joking|joke|ha ha|(?:ha){2,})\b/;
const WHEN_RE = /\b(?:when|whenever|if|after|every time|any time|anytime)\b/;
// A vegetarian leaves out meat by choice. Pork and beef keep their own signs.
const DIET_RE = /\b(?:veg[aei]t[aei]r[a-z]*|vegan|pescatarian|kosher|halal)\b/;
const MEAT_RE = /^(?:meat|chicken|turkey|lamb|venison|poultry|gravy|hot ?dog|gelatin|honey)s?$/;
// The painkiller that is given in place of another one.
const PAINKILLER_ONLY_RE = /^(?:only|just) (?:tylenol|acetaminophen|motrin|advil|ibuprofen)\b|\b(?:tylenol|acetaminophen|motrin|advil|ibuprofen) (?:only|instead)$/;
const AVOID_IT_RE = /\b(?:avoid|away|cannot (?:have|eat|drink|be|get|go|touch|tolerate)|not allowed)\b/;                // "loves them but can't have them"
const CANNOT_BE_NEAR_RE = /\b(?:cannot|not|away|avoids?)\b.*\b(?:near|around|from|touch|pet)$/;           // "we have a dog he cannot be near"
const POINTS_BACK_RE = /\b(?:it|which|they|them|that|those|these|this|all|both|either|too)\b/;
const CHILD_TOO_RE = /^so (?:does|is|has|do|are) (?:he|she|child|we)|^(?:he|she|child|him|her|(?:his |her |my |our )?(?:son|daughter)) (?:(?:does|is|has|it|may|might|could|probably|be) )*(?:too|as well)$|^(?:he|she|child) (?:needs|has|carries) one(?: (?:too|as well))?$|^same (?:for|with) (?:him|her|child)|^as (?:is|does) (?:he|she)/;
const OPENS_LIST_RE = /\b(?:allergic|anaphylactic|intolerant|reacts?|reactions?|sensitivity)(?: [a-z]+)? (?:to|from|with)\b|\ballergy (?:to|includes?|are|is|of)\b/;
const HEADING_RE = /^(?:[a-z]+ ){0,3}(?:allergy|allergic|sensitivity|intolerant)$/;
const CANNOT_EAT_RE = /\b(?:cannot|not|never|unable)\b.*\b(?:eat|drink|food|snacks?|feed)\b/;
const EATING_TIMES_RE = /\b(?:after|before|late|until|much|well|alone|himself|herself|by)\b/;

function read(note, isColumn) {
  const { text, cut } = tidy(note);
  const pieces = splitPieces(text);
  settleSpeakers(pieces);
  shareEndings(pieces);
  readAnswers(pieces);
  lookAround(pieces);
  const joking = JOKE_RE.test(text);
  const laughing = joking || /\b(?:lol|lmao)\b/.test(text);

  const isOnlyWho = (p) => !p.items.length && (p.stance === 'speaker' || TOLD_BY_RE.test(p.text) || (p.words.length === 1 && (p.after.has(':') || p.after.has('-'))));   // "Mom:", "per mom", "Ella -"
  const diet = DIET_RE.test(text);
  const heHasNot = pieces.some(p => HE_HAS_NOT_RE.test(p.text) || HE_IS_FINE_RE.test(p.text));

  const found = new Set();    // the signs
  let unknown = cut;          // an allergy this file has no sign for: always prints ALLERGY
  let unnamed = false;        // "has allergies", an EpiPen: ALLERGY unless something is named
  let pending = null;         // "Allergies" was just said ('heading' or 'said'), nothing named yet
  let pendingAt = -1;         // which piece said it
  let prose = false;          // that list is a sentence, so it ends at the full stop
  let list = isColumn;        // inside "Allergies: ..." or "allergic to ...": unknown items count
  let carry = null;           // the quiet stance a plain item takes over from the piece before
  let likedItems = false;     // the "loves ..." before it named something in the lists
  let last = null;            // the last stance that was not a plain item
  let another = false;        // the `pending` one is beside another allergy: "nuts and other allergies"
  let several = false;        // "allergic to several things"
  let count = 0;              // how many allergens were named and flagged
  let theirPen = false;       // "his cousin carries an EpiPen", for "...and so does he"
  let quiet = [];             // what was named without flagging, for "...but it makes him itch"
  if (isColumn && (pieces.length || note.includes('?'))) pending = 'heading';

  const flag = (items, sure) => {
    const counted = items.filter(i => sure || i.tier !== 'listed');
    for (const i of counted) { if (i.token === GENERIC) unknown = true; else found.add(i.token); }
    count += new Set(counted.map(i => i.at)).size;
    if (counted.length) pending = null;
    return counted.length > 0;
  };
  const openList = (p) => { list = true; prose = !/\ballergy\b/.test(p.text) && !p.after.has(':'); };
  const keepQuiet = (p, n, stance) => { if (p.items.length) quiet.push({ items: p.items, stance, at: n, when: WHEN_RE.test(p.text) }); };

  // "Benadryl if he swells up", "no glitter, skin breaks out"
  const explained = (n) => pieces.slice(Math.max(0, n - 2), n + 3).some(q => /\bbenadryl\b/.test(q.text) && !REL_TAKES_RE.test(q.text)) ||
    pieces.slice(Math.max(0, n - 2), n).some(q => (q.unknown.length && /^(?:please )?no /.test(q.text) && q.finalStance === 'denied') ||
      (q.items.length && q.instruction && q.finalStance === 'warn' && q.items.every(i => i.tier === 'listed')));

  // The last piece before this one that says more than "severe" or "EpiPen".
  const saidBefore = (n) => {
    let k = n - 1;
    while (k > 0 && !pieces[k].items.length && !pieces[k].isStatement && !pieces[k].unknown.length && !pieces[k].strong && !pieces[k].none) k--;
    return pieces[k];
  };
  // "Peanuts and also something else": see ONE_MORE_RE.
  const isOneMore = (p, n) => {
    if (!n || p.items.length || !['other', 'warn'].includes(p.stance)) return false;
    const said = saidBefore(n), before = pieces[n - 1];
    if (!said.flagged || (p.links.has('or') && !list && !/\bsomething else\b/.test(p.text))) return false;
    if ((before.hard || before.soft) && !before.items.length && !p.strong) return false;                     // "gets hives and other things"
    if (ONE_MORE_RE.test(p.text)) return p.strong || !(p.after.has(':') || (p.after.has('-') && p.words.length === 1) || (p.newSentence && JUST_A_REMARK_RE.test(p.text)));
    return (p.links.has('and') || (list && !p.strong && /^(?:something|unknown|an?|some|certain)\b/.test(p.text))) && !p.newSentence && !p.after.has(':') && NO_NAME_RE.test(p.text) &&
      (list || p.strong) && !/^(?:stuff|allergy|allergic|(?:mild|severe|serious|known|possible) allergy)$/.test(p.text);
  };

  pieces.forEach((p, n) => {
    const signs = count;
    readPiece(p, n);
    p.flagged = count > signs || (p.isMore === true);
  });

  // "Has allergies. No photos", "Allergies: yes. Meds: none": this "no" answers another question.
  function isAboutElse(p, n) {
    const said = noThanks(p.text);
    const asked = pieces[n - 1];
    if (n && ANSWER_RE.test(said) && !p.newSentence && pendingAt < n - 1 && asked && HEADING_LINKS.some(m => asked.after.has(m)) && !asked.strong && !asked.items.length && !ABOUT_ALLERGY_RE.test(asked.text)) return true;
    return said.includes(' ') && !p.strong && !ABOUT_ALLERGY_RE.test(p.text) && !/^(?:[a-z]+ )?(?:none|nope|nil|zero|0|negative|neg|nah|neither|zip|zilch|nada)\b(?! (?:severe|serious|bad|life))|^(?:no|not|nothing)(?: (?:one|any|at all|at this time|that|to|now|yet|currently|listed|reported|really|sir|maam|thanks|thank|not|nope|he|she|per|for|mom|dad|noted))/.test(said);
  }

  function readPiece(p, n) {
    const before = pieces[n - 1];
    let { stance } = p;
    if (p.newSentence || p.links.has('but') || p.links.has('because') || (p.links.has('-') && carry !== 'relative' && carry !== 'label')) carry = null;

    if (p.liked && !list && !pending) stance = 'like';
    if (diet && !list && (stance === 'item' || stance === 'warn') && !p.strong && !p.hard && !p.soft && !/\bepipen\b/.test(p.text) && p.items.length) {
      p.items = p.items.filter(i => !MEAT_RE.test(p.words.slice(i.at, i.end).join(' ')));
      if (!p.items.length) { p.finalStance = last = 'warn'; return; }
    }

    // "Dad has a bee allergy and so does she."
    const tooWho = whoHasItToo(p.text);
    const theirs = p.items.length || p.after.has(':') || tooWho ? [] : quiet.filter(q => q.stance === 'relative' && !quiet.some(k => k.at > q.at && k.stance !== 'relative') && !pieces.slice(q.at + 1, n).some(k => k.flagged));      // nothing else was named since
    if (theirs.length && !CHILD_TOO_RE.test(p.text) && !REL_ANY_RE.test(p.text) && isShared(p)) {
      for (const q of theirs) if (q.at >= n - 4) flag(q.items, true);
      if (theirs.some(q => q.at >= n - 4)) { p.finalStance = last = 'warn'; carry = null; return; }
    }
    // "Emma is fine with nuts, Noah is not", "nuts ok for Emma, no for Noah"
    if (!p.items.length && NOT_FINE_RE.test(noThanks(p.text)) && saysNotFine(NOT_FINE_RE.exec(noThanks(p.text)))) {
      const bare = NOT_FINE_RE.exec(noThanks(p.text))[4];      // "Anna may have eggs, not Beth"
      const fine = quiet.filter(q => q.at >= n - 2 && ['allowed', 'eats'].includes(q.stance) && (!bare || pieces[q.at].words.some(isName)));
      for (const q of fine) flag(q.items, true);
      if (fine.length) { p.finalStance = last = 'warn'; carry = null; return; }
    }
    if ((CHILD_TOO_RE.test(p.text) || (tooWho && !p.items.length && !p.after.has(':'))) && (quiet.length || theirPen)) {
      if (theirPen) unnamed = true;
      for (const q of quiet) if (q.stance === 'relative' || q.stance === 'other' || (q.at >= n - 2 && q.stance === 'denied' && isOther(pieces[q.at], tooWho))) flag(q.stance === 'other' ? q.items.filter(i => !isPet(i)) : q.items, true);
      return;
    }
    // "Brother can eat peanuts, he cannot", "loves milk, don't let him", "loves nuts! Allergic!":
    // a few words that name nothing are about the food just before them.
    if (!p.items.length && stance !== 'speaker' && isAboutLast(p)) {
      const back = quiet.filter(q => q.at >= n - 2 && (['like', 'eats', 'allowed', 'relative'].includes(q.stance) || (q.stance === 'other' && !p.newSentence) || (q.stance === 'denied' && /\b(?:still|both)\b/.test(p.text))));
      if (back.length) {
        const nearest = Math.max(...back.map(q => q.at));
        for (const q of back) if (q.at === nearest || (pieces[nearest].links.has('and') && q.at === nearest - 1)) flag(q.items, true);
        p.finalStance = last = 'warn'; carry = null;
        return;
      }
    }
    if (pending === 'heading' && pendingAt === n - 1 && /^(?:yes|y)$/.test(p.text) && !p.newSentence) unnamed = true;      // "Allergies: yes"
    // "Sister is allergic to nuts and Ben!", "Mom can't have nuts, or Ella"
    if (p.words.length === 1 && isName(p.text) && p.text !== 'pregnant' && (p.links.has('and') || p.links.has('or')) && !p.newSentence && !p.after.has(':') && !p.after.has('-')) {
      const same = quiet.filter(q => q.at === n - 1 && q.stance === 'relative');
      for (const q of same) flag(q.items, true);
      if (same.length) return;
    }
    if (stance === 'relative' && p.device) theirPen = true;
    if (stance === 'warn' && SEVERAL_RE.test(p.text)) several = true;
    if (stance === 'warn' && AMONG_RE.test(p.text)) unknown = true;
    p.isMore = isOneMore(p, n);
    if (p.isMore && !p.strong) { unknown = true; p.finalStance = last = 'warn'; carry = null; return; }
    // "mom - eggs, him - nuts"
    if (last === 'relative' && (/^(?:him|her|he|she|child|son|daughter)$/.test(p.text) || (p.words.length === 1 && isName(p.text) && (p.after.has(':') || p.after.has('-'))))) { carry = null; last = 'other'; return; }
    // "Mom:" ends what came before it, and changes nothing in what comes after.
    if (stance === 'speaker') { p.finalStance = last = 'other'; carry = 'label'; list = isColumn; return; }
    if (stance === 'warn' && before && !p.newSentence && aboutThatRelative(p, before)) stance = 'relative';
    if (stance === 'relative' && before && before.stance === 'label' && SPEAKER_RE.test(p.text) && !heHasNot) stance = 'warn';   // "Contact: Mom is allergic to nuts": who to call, then the note goes on
    // "Her sister is allergic to gluten, Violet to strawberries"
    if (n && p.items.length && p.words[1] === 'to' && isChildName(p.words[0]) && pieces.slice(0, n).some(q => q.strong)) stance = 'warn';
    // "Not eggs" beside an allergy is a denial; with nothing else it is a request.
    // "Eggs are fine, milk is not": not fine.
    if (stance === 'not' && last === 'denied' && p.links.has('but')) stance = 'warn';                          // "not allergic to milk but eggs no"
    if (stance === 'not' && before && before.flagged && NO_AFTER_RE.test(p.text) && NO_AFTER_RE.test(before.text)) stance = 'warn';   // "Milk no, eggs no"
    // "Eggs and milk no", "outgrew milk but not eggs"
    if (stance === 'not' && before && before.flagged && ((before.stance === 'item' && !list && p.links.has('and') && NO_AFTER_RE.test(p.text)) || /\boutgr/.test(before.text))) stance = 'warn';
    // "Eggs yes, milk no": with no word of an allergy near it, the milk may be the one to keep away
    if (stance === 'not' && before && before.flagged && / no$/.test(p.text) && / yes$/.test(before.text)) stance = 'warn';
    // "loves nuts but not wheat, allergic"
    if (stance === 'not' && last === 'like' && pieces[n + 1] && /^(?:he is |she is |is )?(?:very |severely )?allerg(?:ic|y)$/.test(noThanks(pieces[n + 1].text))) stance = 'warn';
    // "Loves trains. Milk no", "Mom is allergic to tofu. Milk no"
    if (stance === 'not' && p.newSentence && !p.links.has('but') && ((last === 'like' && !likedItems) || (last === 'relative' && NO_AFTER_RE.test(p.text)))) stance = 'warn';
    // "No photos. Milk no": the first "no" is not about an allergy
    if (stance === 'not' && before && before.none && before.words.length > 1 && !ABOUT_ALLERGY_RE.test(before.text)) stance = 'warn';
    if (stance === 'not') stance = list || ['warn', 'denied', 'like', 'relative'].includes(last) || (!last && found.size) ? 'denied' : 'warn';

    // "Not allergic to mustard, beef yes", "... eggs she is"
    if (last === 'denied' && p.items.length && / (?:yes|(?:he|she) is)$/.test(p.text)) stance = 'warn';

    // "Except" turns round what was said before it.
    if (p.links.has('EXCEPT') && stance !== 'like' && stance !== 'relative') {
      if (last === 'denied' || last === 'eats' || last === 'allowed') {
        const strange = !p.items.length && !p.isStatement && p.unknown.length > 0 && !joking;
        if (strange) unknown = true;
        if (flag(p.items, true) || strange) { last = 'warn'; if (!list) openList(p); carry = null; return; }
      } else if (stance === 'item' && last === 'warn' && before && !before.items.length && OTHERS_RE.test(before.text)) {
        unknown = true; flag(p.items, true); p.finalStance = 'warn'; return;         // "allergic to something else besides peanuts"
      } else if (stance === 'item' && !p.sure && (last === 'warn' || last === 'like')) {
        carry = last === 'warn' ? 'denied' : 'like';
        return;
      }
    }
    // "...so no dogs at their house" goes with Dad's allergy, and the first
    // words after "Brother:" are the brother's ("Brother: no nuts" is asked of us).
    if (last === 'relative' && !CHILD_RE.test(p.text) &&
        ((p.links.has('so') && /\b(?:house|home|household|near them|around them)\b/.test(p.text) && !/\bnot (?:send|give|bring|pack|serve|let)\b/.test(p.text)) || (carry && stance === 'warn' && !namesAChild(p) && !(/\bplease\b|^(?:no|avoid|do not|keep|never|absolutely|they)\b/.test(p.text) && !p.strong) && REL_HEAD_RE.test(before.text) && (p.links.has(':') || (p.links.has('-') && !HOLDER_RE.test(before.text)))))) stance = 'relative';

    // "...but can have cake and muffins": still what he can have.
    if (before && before.canHave && (stance === 'item' || stance === 'other') && !p.links.has(')') && !p.isStatement &&
        (p.links.has('and') || p.links.has('or') || (p.links.has(',') && !p.items.length))) { p.canHave = true; p.finalStance = 'eats'; keepQuiet(p, n, 'eats'); return; }
    p.canHave = (stance === 'eats' || stance === 'allowed') && p.unknown.length > 0;
    // "...and to kale we found that out in August"
    const toWhat = p.words[0] === 'to' ? singular(p.words[1 + leadIn(p.words.slice(1))] || '') : '';
    if (list && joined(p) && p.words[1] !== 'be' && p.unknown.includes(toWhat) && !JOKES.has(toWhat)) { unknown = true; flag(p.items, true); last = 'warn'; return; }
    // "Allergic to soy and corn which is in everything": corn is on the list,
    // whatever is said about it. But "and the dog is outside" is only a dog.
    if (list && joined(p) && p.items.length && p.items[0].at === leadIn(p.words)) {
      const head = p.items.filter(i => i.at === p.items[0].at), after = p.words[head[0].end];
      if (/^(?:which|that)$/.test(after) ||
          (stance === 'other' && p.isStatement && (!head.every(i => ANIMALS.has(i.token)) || (/^(?:at|in|on|from|when|if)$/.test(after) && !AT_HOME_RE.test(p.text))))) { flag(p.items.filter(i => head.includes(i) || i.tier === 'alone'), true); last = 'warn'; return; }
    }
    if (stance === 'item') {
      let as = (p.sure && ['denied', 'relative', 'allowed', 'eats'].includes(carry)) || (p.likely && ['relative', 'allowed', 'eats'].includes(carry)) ? null : carry;     // "milk is fine, bee stings and egg allergy"
      if (as === 'denied' && /\b(?:only|just|still|yes)\b/.test(p.text)) as = null;                                // "not allergic to dogs, only cats"
      // "Dad has a milk allergy, Ben eggs", "Sister: gluten, Ella: peanuts"
      if (as === 'relative' && /^(?:his|hers) (?:is|are)\b/.test(p.text)) as = null;
      if (as === 'relative' && p.unknown.length === 1 && isName(p.words[0]) && p.words.length > 1) as = null;
      if (p.links.has('or') && before && before.finalStance === 'denied') as = before.none && before.unknown.length === 1 && /^no [a-z]+$/.test(before.text) && !p.sure ? null : 'denied';                  // "not eggs or milk"
      if (/^only\b/.test(p.text) && before && before.instruction && before.finalStance === 'warn') as = 'allowed';  // "cannot take Advil, only Tylenol"
      if (PAINKILLER_ONLY_RE.test(p.text) && before && before.finalStance === 'warn' &&                      // "ibuprofen gives her hives so tylenol only"
          (p.links.has('so') || (!list && before.items.some(i => MEDICINES.has(i.token) && i.token !== GENERIC)))) as = 'allowed';
      if (!as && p.links.has('and') && before.finalStance === 'other' && before.isStatement) as = 'other';          // "lives with Grandpa and two dogs"
      if (!as && before && CONDITION_ONLY_RE.test(before.text) && p.items.every(i => i.tier === 'helper')) as = 'medicine';      // "asthma, albuterol"
      if (as === 'label') { carry = null; if (!isSomebody(p, before.stance !== 'speaker')) as = null; }                                // one name, then the note goes on
      if (!as && before && !p.newSentence && before.finalStance === 'other' && FARM_RE.test(before.text) && p.items.every(i => isAnimal(i, p.words))) as = carry = 'other';   // "lives on a farm, cows"
      p.finalStance = as || 'warn';
      if (!as) { if (!flag(p.items, list)) keepQuiet(p, n, 'other'); }
      else {
        keepQuiet(p, n, as);
        // "Has a dog, nuts": the first half explains the dog, not the nuts.
        if (as === 'other') flag(p.items.filter(i => i.tier === 'alone' || p.items.some(k => k.tier === 'instead' && /\bonly\b/.test(p.text)) || ((p.sure || p.likely || p.links.has('/')) && !isPet(i))), true);
        // "Loves soccer, peanuts" is hardly a list of what she loves.
        if (as === 'like' && p.likely && !likedItems) flag(p.items, true);
        if (as === 'like' && (p.sure || (!likedItems && (!p.links.has('and') || (before.stance === 'item' && before.flagged))))) flag(p.items.filter(i => i.tier === 'alone' || (p.sure && !likedItems)), true);
        // "Medications: ibuprofen" is what she takes, unless a list of allergies is open.
        if (as === 'medicine') flag(p.items.filter(i => (list ? i.tier !== 'helper' : i.tier === 'alone')), true);
      }
      return;
    }
    p.finalStance = stance;
    if (p.help.length) quiet.push({ items: p.help, stance: 'medicine', at: n });     // "gave amoxicillin for strep, he broke out"

    if (stance === 'warn') {
      last = 'warn'; carry = null;
      if (MAKES_ILL_RE.test(p.text) && (pieces.slice(0, n).every(isOnlyWho) || /\b(?:foods?|something)\b/.test(p.text))) unnamed = true;
      const next = pieces[n + 1];
      if (p.device && !p.items.length && next && NO_PEN_RE.test(noThanks(next.text)) && HEADING_LINKS.some(m => p.after.has(m))) return;      // "EpiPen: no"
      if (p.device) unnamed = true;
      if (p.text === 'epipen' && before && !p.newSentence) flag(quiet.filter(q => q.at === n - 1 && q.stance === 'other').flatMap(q => q.items.filter(i => !isPet(i))), true);    // "we think kiwi (EpiPen)"
      const opens = OPENS_LIST_RE.test(p.text) || (!p.items.length && HEADING_RE.test(p.text));
      // "Food allergies and seasonal allergies" are two; hay fever explains only itself.
      if (pending && p.strong && p.items.length && p.items.every(i => i.token === 'SEASONAL') && (pending === 'said' || pendingAt < n - 1)) unnamed = true;
      // "Allergic to vegetables lol": with a laugh, only a real allergen counts.
      if (laughing && p.items.length && p.items.every(i => i.token === GENERIC && i.tier === 'listed')) { p.finalStance = 'other'; return; }
      if (flag(p.items, p.strong || p.hard || p.soft)) { if (p.strong && opens && !list) openList(p); return; }
      if (flag(p.items.filter(i => quiet.some(q => q.stance === 'relative' && q.items.some(k => k.token === i.token))), true)) return;   // "Mom is allergic to latex so no balloons"
      keepQuiet(p, n, 'other');                                                        // "no stickers, hives"

      const object = objectOf(p);
      if (object === 'harmless' || (joking && object === 'unknown')) { p.finalStance = 'other'; return; }
      if (p.strong && object === 'unknown') { unknown = true; pending = null; if (!list) openList(p); return; }

      // Nothing named here. "Loves cats but is allergic", "it gives her hives":
      // the allergen was named just before.
      const but = p.links.has('but') || p.links.has('because');
      const dangling = CANNOT_BE_NEAR_RE.test(p.text);
      const pointsBack = POINTS_BACK_RE.test(p.text) || dangling;
      // "Sister has a nut allergy, milk = hives", "sesame and shellfish - allergic": the food right
      // before the mark, and the ones listed with it, whoever came before them
      let hit = false;
      if ((p.strong || p.hard || p.soft) && !p.newSentence && p.words.length < 6 && ['=', '-', '('].some(m => p.links.has(m)) && !REL_ANY_RE.test(p.text)) {
        for (let k = n - 1; k >= 0 && pieces[k].stance === 'item' && !pieces[k].flagged; k--) {
          for (const q of quiet) if (q.at === k && q.stance !== 'medicine' && !(k < n - 1 && q.items.some(isPet))) hit = flag(q.items, true) || hit;
          if (!joined(pieces[k]) || !(pieces[k].links.has('and') || pieces[k].links.has('/') || pieces[k].links.has('or'))) break;
        }
      }
      if (ADJECTIVE_RE.test(p.text) || p.hard || p.soft || (p.strong && but) || (pointsBack && AVOID_IT_RE.test(p.text))) {
        // "Dogs are fine, cats make her sneeze - allergic": the cats explain it.
        const near = !but && before && before.finalStance === 'warn' && before.items.length ? n - 1 : n - 2;
        const meant = quiet.filter(q => (pointsBack && q.at >= n - 4 && !(dangling && ['relative', 'denied'].includes(q.stance))) ||
          (q.at >= near && !p.newSentence && !['denied', 'relative'].includes(q.stance) && (p.strong || p.hard || but || q.when || MAKES_ILL_RE.test(p.text) || ['other', 'medicine', 'eats'].includes(q.stance))));
        for (const q of meant) {
          // "Benadryl in her backpack, swells up" is the help; "gave her Benadryl, broke out" may be the harm.
          if (q.items.every(i => i.tier === 'helper') && !/\b(?:gave|given|took|had|tried)\b/.test(pieces[q.at].text)) unnamed = true;
          else flag(q.items, true);
        }
        if (meant.length) return;
      }
      if (hit) return;
      if (p.strong && before && before.finalStance === 'denied' && (p.links.has('or') || p.links.has('/'))) { p.finalStance = 'denied'; return; }  // "no asthma or allergies"
      if (p.strong) {
        if (pending) unnamed = true;
        another = p.isMore || (another && !!pending);
        pendingAt = n;
        pending = HEADING_LINKS.some(m => p.after.has(m)) ? 'heading' : 'said';
        if (opens && !list) openList(p);
      } else if (p.hard || AFTER_FOOD_RE.test(p.text) || (p.soft && SKIN_RE.test(p.text) && !CONDITION_ONLY_RE.test(p.text) && explained(n)) || (CANNOT_EAT_RE.test(p.text) && !EATING_TIMES_RE.test(p.text))) unnamed = true;
      return;
    }

    if (stance === 'denied') {
      last = 'denied';
      if ((p.none && !isAboutElse(p, n) && (pending === 'heading' || !/\b(?:food|drug|else|other|related|serious|major)\b/.test(p.text))) || (pending === 'heading' && !isAboutElse(p, n) && (!p.newSentence || !n))) pending = null;           // "Allergies: none"
      // "Not allergic to peanuts, eggs, milk" keeps going; "no allergies" does not.
      carry = p.items.length && /\b(?:to|with|from|about|by)\b/.test(p.text) ? 'denied' : null;
      keepQuiet(p, n, stance);
      if (!p.items.length || p.strong) list = isColumn;
      return;
    }

    // "does not like loud noise nuts - severe", "mom cannot have milk, tree nuts - severe"
    if (!p.items.length && !p.newSentence && (p.links.has('-') || p.links.has('(')) && /^(?:(?:very|really) )?(?:severe|severely|serious|bad|mild|anaphylactic)$/.test(p.text)) {
      const it = quiet.filter(q => q.at === n - 1 && (pieces[q.at].stance === 'item' || ['like', 'other'].includes(q.stance)));
      for (const q of it) flag(q.items.filter(i => !isPet(i)), true);
      if (it.length) { p.finalStance = last = 'warn'; return; }
    }

    if (stance === 'other') {
      if (carry === 'label') carry = null;
      const nextBullet = p.bullet && before && before.bullet && before.finalStance === 'warn';
      if ((list || nextBullet) && (!p.isStatement || isColumn)) {
        const hit = flag(p.items, true);
        // Two words after a full stop may be the next item; "Ride home:" is not.
        const short = p.newSentence ? p.words.length <= 3 && !p.after.has(':') && (!prose || nextBullet) : p.words.length <= 5;
        if (!hit && !p.isStatement && short && !joking && !/^(?:his|her|my|our|their) |\bcareful\b/.test(p.text) && p.unknown.some(w => !JOKES.has(w))) { unknown = true; pending = null; }
        return;
      }
      last = 'other';
      if (p.isStatement) list = isColumn;
      // An allergen nobody mentions by chance flags, unless it is where Mom works.
      if (p.endsSure || !REL_ANY_RE.test(p.text) || !THEIR_LIFE_RE.test(p.text) || REPORTS_RE.test(p.text) || TOLD_BY_RE.test(p.text) || (p.items.length && p.items[p.items.length - 1].end === p.words.length && NEXT_THING_RE.test(p.text))) flag(p.items.filter(i => i.tier === 'alone' || (i.tier === 'instead' && /\bonly\b/.test(p.text)) || p.endsSure === 'all' || (p.endsSure && i.end === p.words.length && !isPet(i))), true);
      if (p.items.length) carry = 'other';
      keepQuiet(p, n, stance);
      return;
    }

    // "(can have baked)", "eats everything": about no allergen, so a list goes on.
    if (!p.items.length && (stance === 'allowed' || stance === 'eats')) { last = stance; return; }
    // allowed, eats, like, medicine, relative
    if (isColumn && last !== 'denied' && ['eats', 'like', 'medicine'].includes(stance) && flag(p.items, true)) return;
    if (stance === 'medicine' && list && !TAKES_MEDICINE_RE.test(p.text) && flag(p.items.filter(i => i.tier !== 'helper'), true)) return;   // "Allergies: amoxicillin 250mg"
    last = stance; carry = stance;
    if (stance === 'like' && p.items.length && p.items[p.items.length - 1].end === p.words.length && HOBBY_RE.test(p.words.slice(0, p.items[p.items.length - 1].at).join(' '))) flag(p.items.slice(-1).filter(i => i.tier === 'alone'), true);   // "loves soccer peanuts"
    if (p.endsSure && (stance === 'like' || (stance === 'eats' && p.unknown.length))) flag(p.items.filter(i => i.tier === 'alone' || (p.unknown.length > 0 && i.end === p.words.length && !isPet(i))), true);   // "loves soccer soy and egg allergy"
    likedItems = p.items.some(i => !ANIMALS.has(i.token)) || (p.after.has(':') && !HOBBY_RE.test(p.text));            // "loves dogs, peanuts": the peanuts are not a pet
    if (!MEDICINE_HEADING_RE.test(p.text)) list = isColumn;
    keepQuiet(p, n, stance);
  }

  if ((pending && another) || (several && count === 1)) unknown = true;
  if (pending || /^\s*same as (?:last|before|previous)/.test(text)) unnamed = true;
  // "Dad is allergic to nuts. EpiPen in Ella's bag": then the nuts are the best guess
  if (unnamed && !count && pieces.some(p => p.device && !p.items.length && p.finalStance === 'warn' && CHILDS_PEN_RE.test(p.text))) for (const q of quiet) if (q.stance === 'relative') flag(q.items, true);
  const named = [...found].some(t => t !== 'SEASONAL');   // hay fever never explains an EpiPen
  if (unknown || (unnamed && !named)) found.add(GENERIC);
  // Step 5: is what stays silent plainly quiet? Beside a sign the reader did print, a food it
  // left out is added too, unless the note says no to it ("milk, not eggs", "Eggs: no").
  const saidNo = new Set(found.size ? quiet.filter(q => q.stance === 'denied').flatMap(q => q.items.map(i => i.token)).concat(GENERIC) : []);
  for (const t of lookAgain(text, note)) if (!saidNo.has(t)) found.add(t);
  return ALLERGY_TOKENS.filter(t => found.has(t));        // always the same order
}

// Is this piece about somebody other than `who`? "Sister is not allergic to milk, but Ella is"
const namesAChild = (p) => isName(p.words[0]) && /^(?:is|has|cannot|must|should|gets|reacts|carries|breaks|swells|avoids|needs)$/.test(p.words[1] || '');
const isOther = (p, who) => REL_ANY_RE.test(p.text) || (isName(p.words[0]) && p.words[0] !== who);
const NOT_FINE_RE = /^(?:(?:but|and|now) )*(?:([a-z]+) (?:is|does|do|are|can|has)? ?(?:not|no)(?: (?:ok|okay|fine|allowed|good|have|eat|tolerate|so much))?(?: (?:it|them|any|with (?:it|them)))?|(?:no|not) for ([a-z]+)|not (?:for )?the (other)(?: one)?|not ([a-z]+))$/;
const saysNotFine = (m) => m[3] === 'other' || isChildName(m.slice(1).find(Boolean));
// "Not any more", "can't now", "no longer can", "but not now": it was fine once
const NOT_NOW_RE = /^(?:(?:but|and|he|she|they|it|now|just) )*(?:(?:is|can|does|are) )?(?:not|cannot|no longer)(?: (?:can|is|does|ok|okay|fine|have|eat|it|them))*(?: (?:anymore|any more|any longer|now|today|lately|these days))*$/;
const ABOUT_LAST_RE = /^(?:(?:please|still|but|so|he|she|they|we|both|just|child|also|always|must|should) )*(?:(?:do|does|can|should|must|is|are|to|be) )?(?:not|never|cannot|avoid|avoids|allergic|no (?:more|way)|keep|send none|none)(?: (?:be|to|please|let|give|given|have|eat|feed|serve|offer|share|him|her|them|child|any|it|that|those|some|allowed|ever|for|both|at all|all|away|from|home|though|here|at|church|school|avoid|get|either|send|pack|with|in|to))*$/;
const isAboutLast = ({ text, links, newSentence, words }) => isShortNo({ text: noThanks(text), links, newSentence, words });
const isShortNo = (p) => (p.newSentence && /^(?:(?:he|she|child) is |is )?(?:(?:very|severely|so|super) )*allergic$/.test(p.text)) || (ABOUT_LAST_RE.test(p.text) && (/^(?:.* )?(?:cannot|not|never|avoids?|away|none)\b/.test(p.text)) &&
    !/^(?:(?:he|she|they|child) )?(?:is |are )?(?:not|never)(?: (?:him|her|he|she|child|them))?$/.test(p.text) && !/^(?:none|not at all|not (?:allergic|have (?:it|any|that|them)))$|\b(?:is|does|are|(?<!please |^)do) not(?: (?:allergic|have (?:it|any|that|them)))?(?: either)?$/.test(p.text) && !/\bnot allergic\b/.test(p.text)) ||
  (isName(p.words[0]) && /^[a-z]+ (?:cannot(?: either| have (?:it|them|any))?|(?:does|is|should|must) (?:not|never) (?:have|eat|allowed)|(?:should|must) not)$/.test(p.text)) ||
  /^(?:(?:it|that|they) (?:is|are) )?(?:off (?:the )?(?:limits|table|menu)|no way|(?:the )?answer is no|(?:please |just )*say no)$/.test(p.text) || (p.text === 'no' && p.links.has('but')) || (p.text === 'allergy' && p.links.has('(')) ||
  (/\b(?:any ?more|any longer|now|no longer|today|lately)\b/.test(p.text) && NOT_NOW_RE.test(p.text));

// "Allergic to deet" names something without a sign; "allergic to something in
// the lunch" names nothing; "allergic to bedtime" is no allergy.
function objectOf(p) {
  const m = /\b(?:allergic|anaphylactic|intolerant|allergy|reacts?|reacted|reactions?|sensitivity|sensitive)(?: [a-z]+ly)? (?:to|from|includes?) (.+)$/.exec(p.text);
  const harmless = /\b(?:allergic|allergy|anaphylactic)\b/.test(p.text) ? JOKES : SENSORY;
  for (const w of m ? m[1].split(' ').map(singular) : []) {
    if (w === 'something' || w === 'unknown') return 'none';
    if (harmless.has(w)) return 'harmless';
    if (STOPPER.has(w)) break;
    if (!FILLER.has(w) && !/^\d/.test(w)) return 'unknown';
  }
  const front = /([a-z]+) (?:allergy|intolerant|sensitivity)\b/.exec(p.text);
  const word = front && singular(front[1]);
  if (SENSORY.has(word)) return 'harmless';
  return word && !FILLER.has(word) && !STOPPER.has(word) ? 'unknown' : 'none';
}

// == Step 5: the net ==========================================================
// Before a note prints nothing, allergy-net.js takes a second, simple look at all of it.
const lookAgain = makeNet({
  findItems, isName, relative: REL, generic: GENERIC,
  isPet: (i, words) => ANIMALS.has(i.token) || isAnimal(i, words), isMedicine: (i) => MEDICINES.has(i.token) && i.token !== GENERIC || i.tier === 'helper',
  isJoke: (word) => JOKES.has(singular(word)),
});

function safely(text, isColumn) {
  let note = '';
  try {
    if (text === null || text === undefined || text === false) return [];
    note = String(text);
    return note.trim() ? read(note, isColumn) : [];
  } catch (e) {
    return note ? [GENERIC] : [];   // never lose a note, never pass its words on
  }
}

// The tokens for a free Notes text, in a fixed order, or [] for nothing.
// Never throws, never returns any of the note's own words.
function parseAllergies(notes) { return safely(notes, false); }

// The same for a roster column that is headed "Allergies": every item in it is
// an allergy, an unknown one gives ALLERGY, and none / no / n/a give nothing.
function parseAllergyColumn(text) { return safely(text, true); }

// Every allergy on a roster row: the one way the rest of the app asks. TwoTimTwo's
// export has only Notes; a list typed by hand may have an Allergies column. Both
// are read, and what either one names prints.
function allergiesFor(record) {
  const { Allergies: column, Notes: notes } = record || {};
  const found = new Set([...parseAllergyColumn(column), ...parseAllergies(notes)]);
  return ALLERGY_TOKENS.filter(t => found.has(t));
}

module.exports = {
  parseAllergies, parseAllergyColumn, allergiesFor, allergyWord, isAllergyToken,
  ALLERGY_WORD, ALLERGY_TOKENS,
};
