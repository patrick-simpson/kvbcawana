'use strict';
// The allergy reader. Turns the free Notes text of a roster row into the short
// tokens a name tag prints as warning signs (NUTS, SHELLFISH, BEES ...).
//
// Needs no other module, so a test can load it alone. eligibility.js re-exports
// the names the rest of the app already uses (parseAllergies, ALLERGY_WORD...).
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
// (no / none / not / without / denies / n/a / NKDA ...), anything hedged or
// unsure still flags, and when two readings are possible the flagging one wins.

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
    alone: words('pea?nuts?|tree.?nuts?|nuts?|cashews?|almonds?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|nutella|marzipan|pralines?|filberts?') },
  { token: 'DAIRY', word: 'Dairy',
    alone: words('dairy|milk|lactose|buttermilk|diary[\\s-]*free'),
    // Only with a cue: "likes cheese" is not an allergy. Peanut butter is
    // stripped first (see withoutNutButters) so it stays NUTS only.
    cued: words('cheese|whey|casein|caseinate|yogh?urts?|butter|cream|ice\\s*cream|custard|ghee') },
  { token: 'GLUTEN', word: 'Gluten', alone: words('gluten|wheat|celiac|coeliac') },
  { token: 'EGG', word: 'Egg', alone: words('eggs?') },   // \b keeps "eggnog" out
  { token: 'DYE', word: 'Dye',
    alone: /\bdyes?\b|\bfood\s*colou?ring\b|\bartificial\s+colou?r(?:ing)?\b|\bred\s*(?:#|no\.?\s*)?(?:40|3)\b|\byellow\s*(?:#|no\.?\s*)?[56]\b|\bblue\s*(?:#|no\.?\s*)?[12]\b|\bgreen\s*(?:#|no\.?\s*)?3\b/i },

  // Then everything else, each decided one by one.
  { token: 'FISH', word: 'Fish',
    cued: words('fish|salmon|tuna|cod|tilapia|anchov(?:y|ies)|sardines?|halibut|trout') },
  { token: 'SHELLFISH', word: 'Shellfish',
    alone: words('shell\\s?fish|crustaceans?|mollus[ck]s?'),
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
  { token: 'PENICILLIN', word: 'Penicillin', alone: words('pen+ic+illin|penicilin') },
  { token: 'AMOXICILLIN', word: 'Amoxicillin', alone: words('amoxi?cillin|amoxil') },
  { token: 'SULFA', word: 'Sulfa', alone: words('sulfa|sulpha|sulfonamides?|bactrim') },
  { token: 'ANTIBIOTICS', word: 'Antibiotics', cued: words('antibiotics?') },
  { token: 'IBUPROFEN', word: 'Ibuprofen', cued: words('ibuprofen|motrin|advil|nsaids?') },
  { token: 'ASPIRIN', word: 'Aspirin', cued: words('aspirin') },

  // Hay fever. "Seasonal allergies" is the one named allergy that is not a thing.
  { token: 'SEASONAL', word: 'Seasonal',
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
// Strong: the note is saying "allergy" in so many words (misspellings too:
// alergic, allergys, allergey).
const STRONG_CUE_RE = /\bal+er+g\w*|\bal+e?rg\w*|\banaphyla\w*|\breact(?:s|ed|ion|ions)?\s+to\b|\bintoleran(?:t|ce)\b|\ballergens?\b/i;
// Weak: the note is steering food or contact away from the child, but "avoid
// loud noises" is not an allergy, so these never make the bare 'ALLERGY' alone.
const WEAK_CUE_RE = new RegExp([
  'sensitiv(?:e|ity)\\b',
  'avoid(?:s|ing)?\\b',
  'can[\'\u2019]?t\\s+(?:have|eat|drink|touch)',
  'cannot\\s+(?:have|eat|drink|touch)|can\\s?not\\s+(?:have|eat|drink)',
  'must\\s+not\\s+(?:have|eat)|should\\s+not\\s+(?:have|eat)|shouldn[\'\u2019]?t\\s+(?:have|eat)',
  'do(?:es)?n[\'\u2019]?t\\s+(?:give|feed|let)|never\\s+(?:give|feed)',
  'please\\s+no\\b',
  '\\bno\\s+[a-z\'\u2019 -]{2,30}?\\s+please',
  '\\b[a-z]+-free\\b',
  '\\b(?:gluten|dairy|nut|peanut|soy|egg|corn|wheat|dye|fish|shellfish|sesame|latex)\\s+free\\b',
  'free\\s+(?:of|from)\\b',
].map(p => '(?:' + p + ')').join('|'), 'i');
// Devices that mean an allergy even when the note names none.
const DEVICE_CUE_RE = /\bepi[\s-]?pens?\b|\bepinephrine\b|\bauvi[\s-]?q\b|\badrenaline\b|\bsymjepi\b/i;
// "Cannot eat / food / sting" so a weak cue about food counts as an allergy sign.
const FOODISH_RE = /\b(?:eat|food|foods|meds?|medicine|medication|medications|sting|stings|bite|bites)\b/i;

// A clause that says the allergy is NOT there. Only used to hold back the bare
// 'ALLERGY' and the words that need a cue; the old five keep their old rule.
const NEG_CUE_RE = new RegExp([
  '\\b(?:no|not(?!\\s+(?:sure|certain|yet|confirmed))|isn[\'\u2019]?t|doesn[\'\u2019]?t|don[\'\u2019]?t|without|zero|never|nil|denies|denied)\\b[^]{0,30}?\\b(?:al+er+g\\w*|alerg\\w*|intoleran\\w*|reactions?|anaphyla\\w*)',
  '\\b(?:al+er+g\\w*|alerg\\w*|intoleran\\w*)\\W{0,4}(?:to\\s+)?(?:none|nothing|nil|no|n\\/?a|nka|nkda|neither|negative|denied|denies|not\\s+any)\\b',
  '\\bnk(?:d?a|fa)\\b',
].join('|'), 'i');

// Clause-level rules, same as the first version of this reader.
const NEGATION_LEAD_RE = /^(no|none|not(?!\s+(?:sure|certain|confirmed|yet))|without|denies|denied|neither|nil|nkda|nka|nkfa|n[\/\-. ]?a)\b/i;
// "No peanuts please" is a parent asking, not a parent denying.
const NO_PLEASE_RE = /^no\s+(?![^]*\ballerg)[^]+?\s+please\b/i;
const EXCEPTION_SPLIT_RE = /\b(?:except(?:\s+for)?|but|however|besides|aside\s+from|other\s+than|apart\s+from)\b/i;
// "allergic to peanuts and has a dog": the second half is not the allergy.
const AND_SUBJECT_RE = /\s+(?:and|also|plus)\s+(?=(?:he|she|they|his|her|their|has|have|had|loves?|likes?|enjoys?|plays?|is|was|will|mom|dad|mother|father|parents?|takes?|carries|wears|brings|goes|lives|owns|wants|needs)\b)/i;
// Words that start a clause which is something else, ending a list of allergies.
const STOP_RE = /^(?:he|she|they|his|her|their|has|have|had|loves?|likes?|enjoys?|plays?|is|was|will|mom|dad|mother|father|parents?|takes?|carries|wears|brings|goes|lives|owns|wants|needs|mild|severe|moderate|minor|serious|slight|very|only|just|also|too|per|says|see|ask|ok|okay|fine|though|however|likely|probably|possibly|unconfirmed|confirmed|bad)\b/i;
// "Allergic to ..." / "Allergies: ..." open a list; "peanut allergy, severe" does not.
const LIST_OPEN_RE = /\b(?:al+er+g\w*|alerg\w*|intoleran\w*|sensitiv\w*)\s*(?::|-|\u2013|to\b|include[sd]?\b|are\b)/i;
const LIST_BARE_RE = /(?:al+er+g\w*|alerg\w*|intoleran\w*|sensitiv\w*|avoid\w*)\W*(?:to|include[sd]?|are|is|of)?\W*$/i;
// A butter that is a nut butter is not a dairy butter.
const NUT_BUTTER_RE = /\b(?:pea?nut|nut|almond|cashew|sunflower(?:\s+seed)?|soy|cocoa|shea|apple|seed)\s+butter\b/ig;

function matchTokens(seg, cued, out) {
  const plain = seg.replace(NUT_BUTTER_RE, ' nutbutter ');
  for (const v of VOCAB) {
    if ((v.alone && v.alone.test(plain)) || (cued && v.cued && v.cued.test(plain))) out.add(v.token);
  }
  // Peanut butter is a nut: the stripped word above still needs to flag NUTS.
  if (plain !== seg && /\b(?:pea?nut|nut|almond|cashew)\s+butter\b/i.test(seg)) out.add('NUTS');
}

function leadNegated(seg) {
  return NEGATION_LEAD_RE.test(seg) && !NO_PLEASE_RE.test(seg);
}

// Returns the tokens for a Notes/Allergies string, in a fixed order, or [] for
// blank. Never throws, never returns any of the note's own words.
function parseAllergies(allergiesStr) {
  if (!allergiesStr || !String(allergiesStr).trim()) return [];
  const text = String(allergiesStr);

  const found = new Set();
  let generic = false;     // the bare 'ALLERGY'
  let device = false;      // an EpiPen and so on was mentioned
  let pending = false;     // "Allergies:" with the list still to come

  // Blank lines end a list; a single newline does not end a list that was
  // opened with nothing after it ("Allergies:\npeanuts\nkiwi").
  for (const paragraph of text.split(/\n\s*\n/)) {
    let list = { on: false, carry: false, strict: false };
    for (const line of paragraph.split('\n')) {
      for (const sentence of line.split(/[.;]+/)) {
        if (!(list.on && list.carry)) list = { on: false, carry: false, strict: false };
        const sentTokens = new Set();
        let sentCue = false;

        const clauses = sentence.split(',').flatMap(c => c.split(AND_SUBJECT_RE));
        for (const rawClause of clauses) {
          const clause = rawClause.trim();
          if (!clause) continue;
          const wasPending = pending;
          pending = false;

          const segments = clause.split(EXCEPTION_SPLIT_RE);
          const neg0 = leadNegated(segments[0].trim());
          const clauseNeg = NEG_CUE_RE.test(clause);
          const stop = STOP_RE.test(clause);
          const inList = list.on && !stop && !neg0;
          const clauseTokens = new Set();
          let openedList = false;
          let strongHere = false;

          for (let i = 0; i < segments.length; i++) {
            const seg = segments[i].trim();
            if (!seg) continue;
            if (i === 0 && neg0) continue;
            if (i > 0 && leadNegated(seg) && !NO_PLEASE_RE.test(seg)) {
              // "...but not eggs": the old rule scanned it, so the old five still
              // do; the new, cue-dependent words do not.
              matchTokens(seg, false, clauseTokens);
              continue;
            }
            const strong = STRONG_CUE_RE.test(seg);
            const weak = WEAK_CUE_RE.test(seg);
            const segNeg = NEG_CUE_RE.test(seg);
            const hasCue = (strong || weak) && !segNeg;
            // "no known allergies except for dogs": the exception is the allergy.
            const exception = i > 0 && !STOP_RE.test(seg) &&
              ((neg0 && STRONG_CUE_RE.test(segments[0])) || (!neg0 && openedList));
            if (i === 0 && hasCue && !neg0) openedList = true;
            if (strong && !segNeg && !(i === 0 && neg0)) strongHere = true;
            if (hasCue && weak && !strong && FOODISH_RE.test(seg)) strongHere = true;
            const cued = hasCue || exception || inList;
            matchTokens(seg, cued, clauseTokens);
          }

          if (DEVICE_CUE_RE.test(clause)) device = true;
          for (const t of clauseTokens) { found.add(t); sentTokens.add(t); }

          // List bookkeeping.
          if (neg0 || (stop && list.on)) { list = { on: false, carry: false, strict: false }; }
          else if (openedList) {
            const strict = LIST_OPEN_RE.test(clause);
            const carry = strict && LIST_BARE_RE.test(clause);
            list = { on: true, carry, strict };
            if (carry) pending = true;
          } else if (inList && list.strict && clauseTokens.size === 0 && !clauseNeg) {
            // An item in "Allergies: ..." this reader cannot name.
            generic = true;
          }
          if (wasPending && inList) { /* an item arrived: no longer pending */ }
          else if (wasPending && !inList && !openedList) pending = false;
          if (strongHere && clauseTokens.size === 0 && !clauseNeg && !(openedList && pending)) sentCue = true;
        }
        if (sentCue && sentTokens.size === 0) generic = true;
      }
    }
  }
  if (pending) generic = true;                      // "Allergies:" and nothing after it
  if (device && found.size === 0) generic = true;   // an EpiPen and no named allergy
  if (generic && !found.has('SEASONAL') || (generic && found.size === 0)) found.add(GENERIC);

  // Stable, deterministic order regardless of clause order in the source text.
  return ALLERGY_TOKENS.filter(t => found.has(t));
}

module.exports = {
  parseAllergies, allergyWord, isAllergyToken,
  ALLERGY_WORD, ALLERGY_TOKENS,
};
