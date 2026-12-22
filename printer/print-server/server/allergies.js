'use strict';
// The allergy reader. Turns the free Notes text of a roster row into the short
// tokens a name tag prints as warning signs (NUTS, SHELLFISH, BEES ...).
//
// Needs no other module, so a test can load it alone. eligibility.js re-exports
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
// safety incident. So a clause is only ever silenced by an explicit "no"
// (no allergies / none / not allergic / denies / n/a / NKDA ...), anything hedged or
// unsure still flags, and when two readings are possible the flagging one wins:
// a plain "no nuts" is a parent asking us to keep them away, so it prints.

// ── The vocabulary ───────────────────────────────────────────────────────────
// token, the word a tag prints under its sign, and two patterns:
//   alone  counts with no allergy wording anywhere near it (nuts, sesame,
//          latex, penicillin: nobody mentions these in a roster note for fun)
//   cued   counts only when an allergy cue is near it ("has a dog", "loves
//          fishing" and "likes strawberries" must NOT flag)
// Order here is the order tags print them: the old five first, as before.
const words = (list) => new RegExp('\\b(?:' + list + ')\\b', 'i');

const VOCAB = [
  // The original five keep their names, order and every case they caught.
  { token: 'NUTS', word: 'Nuts',
    alone: words('pea?nuts?|pnuts?|pea?nut[\\s-]?butter|pine[\\s-]?nuts?|tree.?nuts?|nuts?|cashews?|almonds?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|nutella|marzipan|pralines?|filberts?') },
  { token: 'DAIRY', word: 'Dairy',
    alone: words('dairy|milk|lactose|buttermilk|diary[\\s-]*free'),
    // Only with a cue: "likes cheese" is not an allergy. Peanut butter is
    // stripped first (see NUT_BUTTER_RE) so it stays NUTS only.
    cued: words('cheese|whey|casein|caseinate|yogh?urts?|butter|(?<!(?:rash|skin|itch|eczema|cortisone|steroid)\\s)cream(?!\\s+(?:for|on)\\b)|custard|ghee') },
  { token: 'GLUTEN', word: 'Gluten', alone: words('glut[ei]n|wheat|celiacs?|coeliacs?'), cued: words('gf') },
  { token: 'EGG', word: 'Egg', alone: words('eggs?') },   // \b keeps "eggnog" out
  { token: 'DYE', word: 'Dye',
    alone: /\bdyes?\b|\bfood\s*colou?r(?:ing|s)?\b|\bartificial\s+colou?r(?:ing)?\b|\bred\s*(?:#|no\.?\s*)?(?:40|3)\b|\byellow\s*(?:#|no\.?\s*)?[56]\b|\bblue\s*(?:#|no\.?\s*)?[12]\b|\bgreen\s*(?:#|no\.?\s*)?3\b/i },

  // Then everything else, each decided one by one.
  { token: 'FISH', word: 'Fish',
    // Never the "fish" inside "shell-fish": a leader would keep the wrong food away.
    cued: words('(?<!shell?[\\s-]?)fish|salmon|tuna|cod|tilapia|anchov(?:y|ies)|sardines?|halibut|trout') },
  { token: 'SHELLFISH', word: 'Shellfish',
    alone: words('shell?[\\s-]?fish|crustaceans?|mollus[ck]s?'),
    cued: words('shrimps?|prawns?|lobsters?|crawfish|crayfish|crabs?|clams?|oysters?|scallops?|mussels|seafood') },
  { token: 'SOY', word: 'Soy', cued: words('soy|soya|soybeans?|edamame|tofu') },
  { token: 'SESAME', word: 'Sesame', alone: words('sesame|tahini') },
  { token: 'COCONUT', word: 'Coconut', cued: words('coconuts?') },
  { token: 'STRAWBERRY', word: 'Strawberry', cued: words('strawberr(?:y|ies)') },
  { token: 'BERRIES', word: 'Berries', cued: words('berries|blueberr(?:y|ies)|raspberr(?:y|ies)|blackberr(?:y|ies)') },
  { token: 'KIWI', word: 'Kiwi', cued: words('kiwis?|kiwi\\s?fruit') },
  { token: 'BANANA', word: 'Banana', cued: words('bananas?') },
  { token: 'PEACH', word: 'Peach', cued: words('peach(?:es)?|nectarines?|apricots?|plums?') },
  { token: 'CITRUS', word: 'Citrus', cued: words('citrus|oranges?|lemons?|limes?|grapefruits?|tangerines?|clementines?') },
  { token: 'TOMATO', word: 'Tomato', cued: words('tomato(?:es)?') },
  { token: 'CORN', word: 'Corn', cued: words('corn|maize') },
  { token: 'CHOCOLATE', word: 'Chocolate', cued: words('chocolate|cocoa|cacao') },
  { token: 'MUSTARD', word: 'Mustard', cued: words('mustard') },
  { token: 'PORK', word: 'Pork', cued: words('pork|bacon|ham|pig') },
  { token: 'BEEF', word: 'Beef', cued: words('beef|steak') },

  // Stings and bites.
  { token: 'BEES', word: 'Bee stings',
    alone: words('bee[\\s-]?stings?|bee\\s+venom|stung\\s+by\\s+(?:a\\s+)?bees?|honey\\s?bee\\s+stings?'),
    cued: words('bees?|honey\\s?bees?|stings?|stung') },
  { token: 'WASP', word: 'Wasps',
    alone: words('(?:wasp|hornet|yellow\\s?jacket)[\\s-]?stings?'),
    cued: words('wasps?|hornets?|yellow\\s?jackets?') },
  { token: 'BITES', word: 'Insect bites',
    cued: words('(?:insect|bug|mosquito|spider|tick|ant)[\\s-]?(?:bites?|stings?)|mosquito(?:es)?|ticks?|spiders?|(?:fire\\s)?ants?') },

  // Things in the air and on the skin.
  { token: 'LATEX', word: 'Latex', alone: words('latex|rubber\\s+gloves?') },
  { token: 'POLLEN', word: 'Pollen', cued: words('pollen|ragweed') },
  { token: 'GRASS', word: 'Grass', cued: words('grass(?:es)?') },
  { token: 'DUST', word: 'Dust', cued: words('dust|dust\\s?mites?') },
  { token: 'MOLD', word: 'Mold', cued: words('mou?lds?|mildew') },
  { token: 'CATS', word: 'Cats', cued: words('cats?|kittens?|felines?') },
  { token: 'DOGS', word: 'Dogs', cued: words('dogs?|puppy|puppies|canines?') },
  { token: 'HORSES', word: 'Horses', cued: words('horses?|ponies|pony') },
  { token: 'PETS', word: 'Pets', cued: words('dander|pet\\s+hair|animals?|pets?|fur') },
  { token: 'ADHESIVE', word: 'Bandages', cued: words('bandages?|band[\\s-]?aids?|adhesives?|tape') },
  { token: 'SUNSCREEN', word: 'Sunscreen', cued: words('sun\\s?screen|sunblock|sun\\s?block|sun\\s?lotion') },
  { token: 'NICKEL', word: 'Nickel', cued: words('nickel') },
  { token: 'PERFUME', word: 'Perfume', cued: words('perfumes?|fragrances?|scents?') },

  // Medicines.
  { token: 'PENICILLIN', word: 'Penicillin', alone: words('pen+ic+illin|penicilin|pcn') },
  { token: 'AMOXICILLIN', word: 'Amoxicillin', alone: words('amox[iy]?cillin|amoxil|amox') },
  { token: 'SULFA', word: 'Sulfa', alone: words('sulfa|sulpha|sulfonamides?|bactrim') },
  { token: 'ANTIBIOTICS', word: 'Antibiotics', cued: words('antibiotics?') },
  { token: 'IBUPROFEN', word: 'Ibuprofen', cued: words('ibuprofen|motrin|advil|nsaids?') },
  { token: 'ASPIRIN', word: 'Aspirin', cued: words('aspirin') },

  // Hay fever. "Seasonal allergies" is the one named allergy that is not a thing.
  { token: 'SEASONAL', word: 'Seasonal',
    cued: words('seasonal'),                      // "Allergies: seasonal, mango"
    alone: /\bseasonal\s+(?:allerg\w*|alerg\w*)|\bhay[\s-]?fever\b|\ballergic\s+rhinitis\b|\b(?:spring|fall|autumn)\s+allerg\w*/i },
];

// 'ALLERGY' is last: "there is an allergy and this reader cannot tell what".
const GENERIC = 'ALLERGY';
const ALLERGY_TOKENS = Object.freeze([...VOCAB.map(v => v.token), GENERIC]);

// The word printed under a sign. An unknown token (old history, a newer build)
// still gets a sensible word rather than the note's text or nothing.
const ALLERGY_WORD = Object.freeze(Object.assign(
  Object.fromEntries(VOCAB.map(v => [v.token, v.word])), { [GENERIC]: 'Allergy' }));
function allergyWord(token) {
  return ALLERGY_WORD[String(token || '').toUpperCase()] || 'Allergy';
}
function isAllergyToken(token) {
  return Object.prototype.hasOwnProperty.call(ALLERGY_WORD, token);
}

// ── Cues ─────────────────────────────────────────────────────────────────────
// "allergy" and "allergic", with the ways people really spell them: alergic, allergys,
// allegic, algeric, alleric, allgeric. Not "allege", "algebra" or "allegiance".
const ALLERGY = 'a(?:l+er+g|l+e?rg|l+eg(?:ic|y|ies|ys|ie)\\b|lger(?:ic|y|ies)\\b|l+eri(?:c|es|gc?)\\b|llger)\\w*';
// Strong: the note is saying "allergy" in so many words.
const STRONG_CUE_RE = new RegExp(`\\b(?:${ALLERGY}|ana(?:ph|f)[a-z]?l\\w*|react(?:s|ed|ion|ions)?\\s+to|intoleran(?:t|ces?))\\b`, 'i');
// Weak: the note is steering food or contact away from the child, or tells what happens
// after it. But "avoid loud noises" and "has a rash" are not allergies, so these only count
// together with a thing we know, or with food.
const NOT = 'n[\'\u2019]?t';
const WEAK_CUE_RE = new RegExp([
  'sensitiv(?:e|ity|ities)', 'avoid(?:s|ing)?',
  `(?:ca${NOT}|can\\s?not|must\\s+not|should\\s+not|should${NOT}|may\\s+not)\\s+(?:have|eat|drink|touch|be\\s+(?:given|near|around))`,
  `(?:do(?:es)?${NOT}|do(?:es)?\\s+not|never)\\s+(?:give|feed|let|offer|serve)`,
  '(?:not|un)\\s*able\\s+to\\s+(?:have|eat|drink|touch)', 'not\\s+(?:allowed|permitted|supposed\\s+to|to\\s+(?:have|eat|be\\s+given))',
  '(?:keep|stay)s?\\s+(?:\\w+\\s+)?away\\s+from',
  'please\\s+no', 'no\\s+[a-z\'\u2019 -]{2,30}?\\s+please',
  '[a-z]+-free', '(?:gluten|dairy|nut|peanut|soy|egg|corn|wheat|dye|fish|shellfish|sesame|latex|strawberry|chocolate)\\s+free', 'free\\s+(?:of|from)',
  'hives?', 'rash(?:es)?', 'swell(?:s|ing)?', 'swollen', 'itch(?:y|es|ing)?', 'throat', 'break(?:s|ing)?\\s+out', 'wheez(?:es?|ing)',
  'react(?:s|ed)?\\s+(?:very\\s+)?(?:badly|poorly|strongly)', 'react(?:s|ed|ion|ions)?\\s+(?:from|with)',
  'makes?\\s+(?:him|her|them|\\w+)\\s+(?:\\w+\\s+)?(?:sick|ill|vomit|throw\\s+up|sneeze|itch|swell)',
].map(p => '\\b(?:' + p + ')\\b').join('|'), 'i');
// Devices that mean an allergy even when the note names none.
const DEVICE_CUE_RE = /\bepi(?:[\s-]?pens?)?\b|\bepinephrine\b|\bauvi[\s-]?q\b|\badrenalin\w*\b|\bsymjepi\b|\bneffy\b/i;
const NO_DEVICE_RE = /\b(?:no|not|without|does(?:n['\u2019]?t|\s+not)\s+(?:need|have|carry))\s+(?:\w+\s+){0,2}(?:epi|auvi)|\bepi[\s-]?pens?\W{0,3}(?:no|none|not)\b/i;
// "Cannot eat / food / sting" so a weak cue about food counts as an allergy sign.
const FOODISH_RE = /\b(?:eat|food|foods|meds?|medicine|medication|medications|sting|stings|bite|bites)\b/i;

// ── "No" ─────────────────────────────────────────────────────────────────────
// A clause that says the allergy is NOT there. The old five keep their old rule: only a "no"
// at the clause's own start silences them.
const NEG_CUE_RE = new RegExp([
  `\\b(?:no|not(?!\\s+(?:sure|certain|yet|confirmed))|is${NOT}|does${NOT}|do${NOT}|without|zero|never|nil|denies|denied)\\b[^]{0,30}?\\b(?:${ALLERGY}|intoleran\\w*|reactions?|ana(?:ph|f)[a-z]?l\\w*)`,
  `\\b(?:${ALLERGY}|intoleran\\w*)\\W{0,4}(?:to\\s+)?(?:none|nothing|nil|no|n\\/?a|nka|nkda|neither|negative|denied|denies|not\\s+any)\\b`,
  '\\bnk(?:d?a|fa)\\b',
].join('|'), 'i');
const NEGATION_LEAD_RE = /^(?:no|none|not(?!\s+(?:sure|certain|confirmed|yet))|nothing|without|denies|denied|neither|nil|nkda|nka|nkfa|n[\/\-. ]?a)\b/i;
const NOTHING_RE = /^(?:none|nothing|nil|nkda|nka|nkfa|n[\/\-. ]?a|no)\W*$|^(?:none|nothing|denies|denied)\b/i;
// "No drug allergies" leaves the other kinds open.
const ONE_KIND_RE = /\b(?:drugs?|medications?|medicines?|meds?|foods?|seasonal|other|pets?|environmental)\b/i;
// "No nuts", "no red dye", "without gluten", "not allowed milk": a parent asking us to keep it
// away, so it prints. "No nut allergy" and "no problem with milk" do not.
const KEEP_AWAY_RE = /(?:\b(?:no|without|avoid)|\bnot\s+(?:allowed|permitted|supposed\s+to|able\s+to|to\s+(?:have|eat|be\s+given)))\s+(.+)$/i;
const NO_TROUBLE_RE = new RegExp(`\\b(?:${ALLERGY}|intoleran\\w*|ana(?:ph|f)[a-z]?l\\w*|problems?|issues?|trouble|reactions?|concerns?|restrictions?|history|signs?|sensitiv\\w*|longer|more)\\b`, 'i');
// Only things a leader could hand to a child. "No dogs" says what is at home.
const HANDED = new Set(['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE', 'FISH', 'SHELLFISH', 'SOY', 'SESAME', 'COCONUT', 'STRAWBERRY', 'BERRIES', 'KIWI',
  'BANANA', 'PEACH', 'CITRUS', 'TOMATO', 'CORN', 'CHOCOLATE', 'MUSTARD', 'PORK', 'BEEF', 'LATEX', 'ADHESIVE', 'SUNSCREEN', 'PENICILLIN',
  'AMOXICILLIN', 'SULFA', 'ANTIBIOTICS', 'IBUPROFEN', 'ASPIRIN']);

// ── Where one thing ends and the next begins ─────────────────────────────────
const EXCEPTION_SPLIT_RE = /\b(except(?:\s+for)?|excluding|but|however|besides|aside\s+from|other\s+than|apart\s+from)\b/i;
// Words that start a clause about something else: people, and what they like, have and do.
const PEOPLE = 'he|she|they|we|i|you|it|this|that|there|his|her|their|our|my|your|mom|mommy|mum|dad|daddy|mother|father|parents?|grand\\w+|aunt|uncle|brother|sister|siblings?|cousins?|friends?';
const DOES = 'has|have|had|having|loves?|likes?|enjoys?|plays?|is|are|was|were|will|would|takes?|carries|wears|brings?|goes|lives?|owns|wants?|needs?|rides?|drives?|runs?|picks?|picked|sits?|knows?|says?';
const ELSEWHERE_RE = new RegExp(`^(?:${PEOPLE}|${DOES}|per|see|ask|ok|okay|fine|though|please|call|text|if|when|can|may|should|could|must|named)\\b`, 'i');
const NAME_DOES_RE = new RegExp(`^([\\w'\u2019-]+(?:\\s+[\\w'\u2019-]+)?)\\s+(?:${DOES}|makes?)\\b`, 'i');     // "Testkid loves ..."
// "allergic to peanuts and has a dog": the second half is not the allergy.
const AND_SUBJECT_RE = new RegExp(`\\s+(?:and|also|plus)\\s+(?=(?:${PEOPLE}|${DOES}|carr(?:y|ies))\\b)`, 'i');
// Small words before the thing itself: "also", "possibly", "severe", "1)".
const LEAD_IN_RE = /^(?:\W+|\d+\W*|(?:and|or|also|too|plus|only|just|very|really|mild(?:ly)?|severe(?:ly)?|moderate(?:ly)?|minor|serious|slight(?:ly)?|bad(?:ly)?|possibl[ey]|probabl[ye]|likely|maybe|suspected|(?:un)?confirmed|a|an|the|to|some|any|all)\b\s*)+/i;
// "Allergic to ..." / "Allergies: ..." open a list whose every item is an allergy;
// "peanut allergy, severe" does not.
const LIST_OPEN_RE = new RegExp(`\\b(?:${ALLERGY}|intoleran\\w*|sensitiv\\w*|ana(?:ph|f)[a-z]?l\\w*)(?:\\s+(?:list|info|alert|notes?))?\\s*(?:[:=(\u2013-]|to\\b|include[sd]?\\b|are\\b)`, 'i');
const PIECES_RE = /\s*(?:\band\b|\bor\b|&|\+|\/|\s[-\u2013\u2014]\s)\s*/i;
const MEDS_TAKEN_RE = /^(?:meds?|medications?|medicines?|rx)\s*[:-]/i;       // "Medications: ibuprofen" may be what he takes
// A butter that is a nut butter is not a dairy butter.
const NUT_BUTTER_RE = /\b(?:pea?nut|nut|almond|cashew|sunflower(?:\s+seed)?|soy|cocoa|shea|apple|seed)[\s-]*butter\b/ig;

// Words that name nothing: what is left of a clause without them is an allergy we do not know.
// The last line is not allergies but often stands beside one.
const SAYS_NOTHING = new Set(('a an the and or of to in on at with from for by after if when any all some no not his her their he she is are be it its as also too plus only just very so really much many more most other others etc lot ' +
  'mild mildly severe severely moderate minor serious slight slightly bad badly life threatening deadly extreme extremely high low strong strongly possible possibly probably probable likely maybe suspected confirmed unconfirmed known unknown ' +
  'food foods drug drugs med meds medicine medicines medication medications env environmental environment contact airborne topical oral skin insect bug animal seasonal spring fall summer winter ' +
  'product products containing contains based trace traces raw cooked baked fresh fried whole seed seeds oil protein powder juice sauce tree dander hair item items kind kinds type types ' +
  'reaction reactions react reacts hives rash rashes swelling swells swell itch itchy itching eyes nose runny sneezing sneezes sneeze cough throat closes breathing vomit vomiting stomach upset tummy ache sick shock sting stings ' +
  'jr needed required carries carry has have bag backpack purse office front desk benadryl inhaler doctor dr y yes diet free dietary sometimes gets get got form file list note notes info alert action plan ' +
  'asthma asthmatic adhd add autism autistic eczema diabetes diabetic epilepsy seizures shy quiet new picky glasses anxiety anxious vegetarian vegan twin twins').split(' '));
const VOCAB_ALL_RE = new RegExp(VOCAB.flatMap(v => [v.alone, v.cued]).filter(Boolean).map(r => r.source).join('|'), 'gi');
const everywhere = (re) => new RegExp(re.source, 'gi');
const CUES_ALL = [STRONG_CUE_RE, WEAK_CUE_RE, DEVICE_CUE_RE].map(everywhere);

/** The words of a clause that are neither a thing we know nor a word that names nothing. */
function unknownWords(s) {
  let t = s.replace(NUT_BUTTER_RE, ' ').replace(VOCAB_ALL_RE, ' ');
  for (const re of CUES_ALL) t = t.replace(re, ' ');
  return (t.match(/[a-z][a-z'\u2019-]*/gi) || []).filter(w => w.length > 1 && !SAYS_NOTHING.has(w.toLowerCase()));
}

function tokensIn(seg, cued) {
  const plain = seg.replace(NUT_BUTTER_RE, ' nutbutter '), out = [];
  for (const v of VOCAB) {
    if ((v.alone && v.alone.test(plain)) || (cued && v.cued && v.cued.test(plain))) out.push(v.token);
  }
  // Peanut butter is a nut: the stripped word above still needs to flag NUTS.
  if (plain !== seg && !out.includes('NUTS') && /\b(?:pea?nut|nut|almond|cashew)[\s-]*butter\b/i.test(seg)) out.push('NUTS');
  return out;
}

/** What a "no nuts" or a "not allowed milk" asks us to keep away. */
function keptAway(s) {
  const m = KEEP_AWAY_RE.exec(s);
  return m && !NO_TROUBLE_RE.test(m[1]) ? tokensIn(m[1], true).filter(t => HANDED.has(t)) : [];
}

/** Is this clause about something else (he likes, has a dog, Testkid rides the bus)? */
function isElsewhere(s) {
  const t = s.replace(LEAD_IN_RE, '');
  if (ELSEWHERE_RE.test(t) || /\bnamed\b/i.test(t)) return true;
  const m = NAME_DOES_RE.exec(t);
  return !!m && !tokensIn(m[1], true).length;        // but "shrimp is bad" is about shrimp
}

// How far apart two clauses are: a comma, the end of a sentence or a line, a blank line.
const COMMA = 0, SENTENCE = 1, BLANK = 2;
function clausesOf(text) {
  const out = [];
  let gap = BLANK, soft = false;
  for (const paragraph of text.split(/\n{2,}/)) {
    for (const sentence of paragraph.split(/([.;!?\n]+)/)) {
      if (/^[.;!?\n]+$/.test(sentence)) { gap = Math.max(gap, SENTENCE); soft = /^[!?]+$/.test(sentence); continue; }
      for (const part of sentence.split(',').flatMap(c => c.split(AND_SUBJECT_RE))) {
        const clause = part.trim();
        if (!/[a-z0-9]/i.test(clause)) continue;
        out.push({ clause, gap, soft });
        gap = COMMA; soft = false;
      }
    }
    gap = BLANK;
  }
  return out;
}

const MOST = 4000;       // no parent writes more, and a child is waiting at the door
/** The note in plain letters, with long runs of spaces and dashes squeezed. */
function plainText(value) {
  const text = String(value).slice(0, MOST).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/([^\w\s])\1+/g, '$1')
    .replace(/\bno\.? ?(?=\d)/gi, '#');             // "Red No. 40"
  return { text, cut: String(value).length > MOST };
}

// Returns the tokens for a Notes/Allergies string, in a fixed order, or [] for
// blank. Never throws, never returns any of the note's own words.
//
// It walks the note clause by clause and remembers four things: the list of allergies now
// open, whether the word "allergies" still waits for its first item, whether the clause before
// was about allergies at all ("none, except bees"), and the bare things said earlier in the
// sentence ("kiwi, strawberry allergy": the kiwi is one too).
function parseAllergies(allergiesStr) {
  if (!allergiesStr || !String(allergiesStr).trim()) return [];
  const { text, cut } = plainText(allergiesStr);

  const found = new Set();
  let generic = cut;       // the bare 'ALLERGY'
  let device = false;      // an EpiPen and so on was mentioned
  // The open list. strong: the word allergy opened it. strict: "Allergies: ...", so every item is
  // one. many: "peanut allergies, ...". far: a blank line came since, so only bare things count.
  let list = null;
  let waiting = false, talked = false;
  let earlier = [];        // { tokens, unknown, before: in the sentence before }
  let sentence = 0;        // tokens in this sentence so far
  const bare = new Set();  // what a note that is nothing but a list of things names
  let onlyThings = true;

  for (const { clause, gap, soft } of clausesOf(text)) {
    if (gap !== COMMA) { earlier = gap === SENTENCE ? earlier.filter(e => !e.before && !e.unknown).map(e => ({ ...e, before: true })) : []; sentence = 0; }
    if (gap === BLANK) { if (!waiting) talked = false; if (list && !waiting) list = { ...list, far: true }; }

    const got = new Set(), parts = clause.split(EXCEPTION_SPLIT_RE);
    const elsewhere = isElsewhere(clause), unknown = unknownWords(clause).length, thing = !elsewhere && !unknown;
    const aDevice = DEVICE_CUE_RE.test(clause);
    let strong = false, weak = false, no = false, item = false, saidNo = false, about = talked;

    parts.forEach((part, i) => {
      if (i % 2) return;                                                   // the word it was split on
      const seg = part.trim(), exception = i ? parts[i - 1] : '';
      if (!seg) return;
      const leadNo = NEGATION_LEAD_RE.test(seg), says = STRONG_CUE_RE.test(seg);
      const saysNo = says && (leadNo || NEG_CUE_RE.test(seg));
      const away = keptAway(seg);
      away.forEach(t => got.add(t));
      // "please no dogs", "no dogs please": asked for, so a dog counts as well.
      const asked = leadNo && !says && /\bplease\b/i.test(seg);
      const cueWeak = !says && (WEAK_CUE_RE.test(seg) || aDevice);
      if (leadNo && !asked && !(cueWeak && /^not\b/i.test(seg))) {
        // "...but not eggs": the first reader scanned that, so the old five still count there.
        if (exception || soft) tokensIn(seg, false).forEach(t => got.add(t));
        no = true; saidNo = saidNo || saysNo || NOTHING_RE.test(seg);
      } else {
        const off = isElsewhere(seg) && !cueWeak && !/^(?:is|are|does|has)\s+(?:to|some|one)\b/i.test(seg);
        // "No known allergies, except bees": the exception is the allergy.
        const isException = !!exception && about && !off;
        const extra = unknownWords(seg);
        const inList = !!list && !off && !says && (
          list.far ? !extra.length
            : gap === COMMA ? (list.strong || !extra.length) && !(!list.strong && MEDS_TAKEN_RE.test(seg))
              : list.strict ? extra.length <= 4
                : !MEDS_TAKEN_RE.test(seg) && (!extra.length || /^(?:and|also|plus)\b/i.test(seg)));
        const cue = (says && !saysNo) || cueWeak;
        const tokens = tokensIn(seg, cue || isException || inList);
        tokens.forEach(t => got.add(t));
        if (saysNo) saidNo = true;
        if (says && !saysNo) strong = true;
        if (cueWeak) weak = true;
        if (inList) item = true;
        // What we cannot name: "allergic to peanuts and mango", "mango and peanut allergy".
        const open = says && !saysNo && LIST_OPEN_RE.exec(seg), isStrict = open && !/^sensitiv/i.test(open[0]);
        const strictItem = inList && list.strong && !list.far && !MEDS_TAKEN_RE.test(seg) && (list.strict ? gap === COMMA || extra.length <= 2 : list.many && extra.length === 1);
        const named = isStrict ? seg.slice(open.index + open[0].length) : strictItem ? seg
          : says && !saysNo && !off ? seg.replace(/^.*\b(?:has|have|had|with|got)\b/i, '') : isException && (cueWeak || !/^(?:but|however)$/i.test(exception)) ? seg : '';
        const pieces = named.split(PIECES_RE);
        if (pieces.some(p => unknownWords(p).length && !tokensIn(p, true).length && (tokens.length === 0 || !isElsewhere(p)))) generic = true;
        if (cueWeak && !tokens.length && !away.length && !aDevice && FOODISH_RE.test(seg)) generic = true;
      }
      if (says || (NOTHING_RE.test(seg) && waiting)) about = true;
    });

    if (aDevice && !NO_DEVICE_RE.test(clause)) device = true;

    // "Kiwi, strawberry allergy" and "Fish. Anaphylaxis!": what stood before it is an allergy too.
    const trailing = strong && !LIST_OPEN_RE.test(clause), onlySays = strong && !got.size && !unknown;
    if (trailing) {
      const many = /ies\W*$/i.test(clause);
      for (const e of earlier) {
        if (e.before && !onlySays) continue;
        e.tokens.forEach(t => { got.add(t); });
        if (!e.tokens.length && !e.before && e.unknown && e.unknown <= (many ? 2 : 1)) generic = true;
      }
      earlier = [];
    }
    // A note that starts "Peanuts, shrimp" is a list with no heading.
    const aloneThing = thing && !no && !strong && !weak && got.size > 0;
    if (aloneThing && !list) { earlier.forEach(e => { if (!e.unknown) e.tokens.forEach(t => got.add(t)); }); }

    got.forEach(t => found.add(t));
    sentence += got.size;

    // Is "Allergies" still waiting for its first item?
    const hadWaited = waiting;
    if (waiting && (got.size || no || saidNo || unknown || elsewhere)) {
      if (!got.size && !no && !saidNo) generic = true;
      waiting = false;
    }
    if (onlySays && !sentence && !saidNo) waiting = true;

    // Which list is open for the next clause.
    if (strong) list = { strong: true, strict: waiting || LIST_OPEN_RE.test(clause), many: /ies\b/i.test(clause), far: false };
    else if (saidNo) list = ONE_KIND_RE.test(clause) && !NOTHING_RE.test(clause) ? { strong: false, strict: false, far: false } : null;
    else if (elsewhere && !aDevice && !weak) list = null;
    else if (weak && !list) list = aDevice && !got.size ? null : { strong: false, strict: false, far: false };
    else if (aloneThing && !list) list = { strong: false, strict: false, far: false };
    else if (list && gap !== COMMA && !item && !no && !thing && !aDevice) list = null;
    if (hadWaited && list && list.strong) list.strict = true;

    if (!strong && !weak && !no && !item && !elsewhere) earlier.push({ tokens: unknown <= 1 ? tokensIn(clause, true) : [], unknown, before: false });
    if (thing && !no && !strong && !weak && !MEDS_TAKEN_RE.test(clause)) tokensIn(clause, true).forEach(t => bare.add(t));
    else onlyThings = false;
    talked = saidNo || strong || (talked && gap === COMMA && no);
  }

  if (waiting) generic = true;                             // "Allergies:" and nothing after it
  if (onlyThings) bare.forEach(t => found.add(t));         // the whole note is "Bees", or "Shrimp, kiwi"
  // An EpiPen is for something worse than hay fever, so SEASONAL alone does not explain it.
  if (device && ![...found].some(t => t !== 'SEASONAL')) generic = true;
  if (generic) found.add(GENERIC);

  // Stable, deterministic order regardless of clause order in the source text.
  return ALLERGY_TOKENS.filter(t => found.has(t));
}

/**
 * Every allergy on a roster row: the one way the rest of the app asks. TwoTimTwo's export has
 * only Notes. A list typed by hand may have an Allergies column, and there the heading has
 * already said "allergy": a cell that is just "Shrimp" is one. Both are read, and what either
 * one names prints.
 */
function allergiesFor(record) {
  const { Allergies: column, Notes: notes } = record || {};
  const typed = typeof column === 'string' ? column.trim() : '';
  const found = new Set([...(/[a-z]/i.test(typed) ? parseAllergies(`Allergies: ${typed}`) : []), ...parseAllergies(notes)]);
  return ALLERGY_TOKENS.filter(t => found.has(t));
}

module.exports = {
  parseAllergies, allergiesFor, allergyWord, isAllergyToken,
  ALLERGY_WORD, ALLERGY_TOKENS,
};
