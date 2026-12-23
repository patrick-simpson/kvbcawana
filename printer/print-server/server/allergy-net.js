'use strict';
// THE NET under the allergy reader (allergies.js), and nothing more. It runs after the
// reader and asks one question of whatever the reader prints no sign for: has the note
// EARNED that silence?
//
// The reader knows many ways to say "allergy". Parents always know one more, so nobody adds
// rules for wordings here. It is turned round: this file knows the few plain ways to name a
// food and mean no harm (QUIET below). It walks through the note and takes those out, piece
// by piece. Whatever is left over that names a food, or points back to one, AND holds any
// word that hints at danger, refusal or correction (HINT), is a sign. The food's own when the
// leftover names one or stands beside one, ALLERGY otherwise. Not understood = printed.
//
// So: a real allergy that prints nothing is fixed by a word in HINT (or by making a QUIET
// shape narrower). An ordinary note that prints a sign is fixed, if it is worth it, by a word
// in EVERYDAY or a new QUIET shape, and every shape added is a new way to be silent.
//
// Four things print with no such word beside them: a diagnosis ("has alpha gal"), "so is Ella"
// after a relative's allergy, a bare name with the next thought run on ("Nuts Loves dinosaurs"),
// and a reaction to something nobody named ("she swells up", "takis make him sick") or foods in
// general ("dietary restrictions").
//
// Like the reader it gives out fixed tokens only, never a word of the note.

const words = (list) => list.trim().split(/\s+/);

// Any of these in a leftover makes it a warning. HARD ones do even with no food beside them.
const HARD = words(`allerg\\w* anaphyl\\w* intoleran\\w* (?:hyper)?sensitiv\\w* celiac epipen benadryl react\\w* rash\\w* hives? welts? swell\\w* swollen itch\\w* blotch\\w* blister\\w*
  throws? threw vomit\\w* puk(?:es?|ed|ing) gag\\w* chok\\w* breath\\w* wheez\\w* sneez\\w* cough\\w* faint\\w* bloat\\w* cramp\\w* diarrhea tummy stomach\\w* belly gut
  br(?:oke|eaks?|eaking|oken)\\sout scary episodes? urgent attacks? enem(?:y|ies) kryptonite nightmares? disasters? catastroph\\w* trauma\\w* horror avoid\\w* unsafe safe allowed allow forbid\\w* forbidden banned skip\\w* precaution\\w* deadly deathly lethal toxic poison\\w* fatal danger\\w* severe\\w* kill\\w*
  hospital\\w* er ambulance 911 emergency(?!\\scontact) digest\\w* tolera\\w* trigger\\w* flares? substitut\\w* alternativ\\w* ingredients? eliminat\\w* disagree\\w* outgr\\w* gas gassy bumps? lumps? spots risk\\w* harm\\w* threat\\w* expos\\w* contaminat\\w* traces? shock collaps\\w* gasp\\w* antihistamines? nause\\w* goes\\s(?:right|straight)\\sthrough bleed\\w* reject\\w* meltdowns? oit immunotherapy desensiti\\w*`);
// These are said about anything, so with no food in the leftover an EVERYDAY word excuses them.
const SOFT = words(`no not never none nope nah nothing neither nor cannot without free EXCEPT unless until till if when only instead unlike rather bad badly worse worst terribl\\w* horribl\\w* awful\\w* sick ill
  hurts? pains?|painful upset\\w* bother\\w* makes? made making gives? giving turns? turned turning causes? caused gets? stops? stopp\\w* quit careful\\w* caution\\w* warn\\w* beware watch\\w* keeps? keeping hold\\w* (?<!ran\\s)away (?<!fell\\s)(?<!falling\\s)off (?<!got\\s)(?<!going\\s)(?<!goes\\s)out cut sends? toilet bathroom comes?\\s(?:right\\s)?back fail\\w* airborne deal
  limit\\w* restrict\\w* problems? issues? trouble concern\\w* worr\\w* tests? tested testing positive confirm\\w* diagnos\\w* suspect\\w* suspicious mild serious\\w* extreme\\w* strict\\w* must should supposed
  water\\w* runny red puffy eyes? nose skin lips? tongue throat mouth face sores? stings closes? closing tight\\w* tingl\\w* numb\\w* investigat\\w* monster hyper\\w* wild crazy bounces? broke breaks? burns? irritat\\w* it them those these that same also too both now still again anymore yet doctor case thinks?
  exclud\\w* minus besides near around touch\\w* smell\\w* unsure maybe might probably possibl\\w* wary nervous afraid scared hates? refus\\w* dislikes? regret\\w* miserabl\\w* scream\\w* mess\\w* ruin\\w* fight\\w* struggl\\w* difficult\\w* sadly unfortunately migraines? headaches? colou?r blue meds? medicines? medications? nurse clinic labels? shots? hard`);
const HARD_RE = new RegExp(`\\b(?:${HARD.join('|')})\\b`), HINT_RE = new RegExp(`\\b(?:${HARD.concat(SOFT).join('|')})\\b`);

// Club life. "Not potty trained", "no photos", "never late" are about these and not about a food...
const EVERYDAY_RE = new RegExp(`\\b(?:${words(`photos? pictures? facebook social media online release potty trained? diapers? toilet bathroom naps? sleep\\w* bed bedtime tired shy bashful quiet loud noises? noisy talk\\w* speak\\w* speech
  sit sits sitting seats? still stay stays alone leave\\w* left walk\\w* runs? running swim\\w* read\\w* writ\\w* sing\\w* danc\\w* play\\w* games? stairs outside inside wander\\w* home house school church club cubbies puggles sparks awana class grade
  birthday soccer baseball basketball football camp practice sports? late early time wednesdays? sundays? mondays? tuesdays? thursdays? fridays? saturdays? january february march april may june july august september october november december today tonight tomorrow yesterday weeks? months?
  bus car van rides? drive\\w* pick picks picked picking pickup drops? dropoff dropped phone call calls text texts email number address contact custody bag coat jacket shoes? boots? shirt uniform vest handbook book notebook homework verses? dues paid money
  siblings friends? visitor new met morning mornings trains? crafts? color\\w* dark hugs? scared bored cries crying sad mad behavior adhd autism glasses hearing nosebleeds? headaches? cast knee ankle elbow asthma inhaler eczema wait waits waiting dress costume
  hall\\w* room door desk leader teacher director pregnant tv screen stickers? permission waiver form person jelly full hand leash crowds? cold flu fever ran fell falling contagious`).join('|')})\\b`);
// ...unless they come back to it: "no more at club", "not to have it", "doctor says no".
const ABOUT_FOOD_RE = /\b(?:it|them|those|these|one|any|too|also|either|both|eats?|eating|eaten|ate|haves?|having|drinks?|foods?|snacks?|serve|send|share|feed|given?|bring|doctor)\b|^not (?:at|from|in|with|during|after|before|for) /;
const ALLERGY_RE = /\b(?:allergy|allergic|anaphylactic|intolerant|celiac|epipen)\b/;
// A diagnosis that is an allergy by itself, with no other word: "has alpha gal", "Sam has FPIES".
const DIAGNOSIS_RE = /^(?:alpha gal|fpies|eoe|mcas)$/;
// A reaction to something nobody named: "she swells up", "bubble bath gives her a rash". A bump, a
// cold, tears or a skin trouble that is always there explains it.
const REACTION_RE = /\bhives\b|\bswells\b|\b(?:lips?|face|throat|tongue|mouth|eyes?)\b(?: [a-zKN]+){0,3} (?:puffy|swell\w*|swollen|clos\w+|tingl\w*|itch\w*)|\b(?:gives?|gave|giving|causes?|makes?|made)(?: [a-zKN]+){0,3} (?:rash\w*|itch\w*|swell\w*)|\bstung\b.* (?:bad|awful|swollen)\b/;
const EXPLAINED_RE = /\b(?:no|not|never)(?: [a-zKN]+){0,2} (?:rash\w*|hives|swell\w*|itch\w*)|^R\b|\b(?:cry|crying|cries|cried|eczema|contagious|ankle|knee|wrist|elbow|foot|toe|finger|fell|bumped|baseball|hit|tooth|teeth|dentist|cold|sprain\w*)\b/;
// The same said more loosely, so more can explain it: a car ride, the heat, nerves, "no food issues".
const ILL_WORDS = '(?:rash\\w*|itch\\w*|swell\\w*|blotch\\w*|br(?:eaks?|oke|oken|eaking) out|(?:throws?|threw|throwing) up|vomit\\w*|puk(?:es?|ed|ing)|chok\\w*|wheez\\w*|nause\\w*|diarrhea|(?:tummy|stomach|belly) ?(?:aches?|hurts?|pains?|cramps?|upset)|tummyaches?|stomachaches?)';
const LOOSE_REACTION_RE = new RegExp([
  '\\b(?:lips?|face|throat|tongue|mouth|eyes?|skin|hands?)\\b(?: [a-zKN]+){0,3} (?:itch\\w*|burns?|burning|peel|peels|peeling|blister\\w*)',
  // Something MAKES the child ill: "takis make him break out", "gives her a tummy ache", "upsets his stomach"
  `\\b(?:gives?|gave|giving|causes?|makes?|made|making)(?: [a-zKN]+){0,3} ${ILL_WORDS}|\\b(?:makes?|made|making)(?: [a-zKN]+){0,2} (?:sick|ill)\\b|\\b(?:upsets?|hurts?|bothers?)(?: K)? (?:tummy|stomach|belly)`,
  // ...or it comes when he has some, or goes right through him; and breaking out needs no reason at all
  `\\b(?:sick|${ILL_WORDS}) (?:(?:when(?:ever)?|if|after|every time)(?: K)? (?:has|have|had|having|eats?|ate|eating|drinks?|drank|drinking|touch\\w*) [a-zN]|from [a-zN])`,
  '\\bbr(?:eaks?|oke|eaking) out\\b(?! (?:in(?:to)? )?(?:song|sing\\w*|danc\\w*|laugh\\w*|tears|sweat\\w*))|\\bgoes (?:right|straight) through K\\b',
  // Foods in general: "food issues", "dietary restrictions", "hypersensitive" (to noise is another matter)
  '\\bdietary (?:restrictions?|issues?|problems?|limitations?|concerns?|needs)|\\bhyper ?sensitiv\\w*(?!.*\\b(?:nois\\w*|loud|sounds?|lights?|touch\\w*|textures?|cloth\\w*|tags|sensory|crowds?|changes?|criticism|feelings?|emotion\\w*|pain|hearing)\\b)',
].join('|'));
const LOOSE_EXPLAINED_RE = /\b(?:no|not|never)(?: [a-zKN]+){0,4} (?:restrictions?|issues?|problems?|limitations?|concerns?|needs|sensitiv\w*)|\b(?:does not|did not|never)(?: [a-zKN]+){0,2} (?:sick|ill|break|throws?|vomits?|pukes?)|\b(?:rides?|riding|cars?|van|bus|boat|swing\w*|spin\w*|run|runs|running|heat|hot(?! dogs?\b)|nerv\w*|anxi\w*|stress\w*|tired|loud|nois\w*|fever|flu|virus|motion|blood|coughing|too (?:much|many|fast|hard))\b/;
const hasReaction = (text) => REACTION_RE.test(text) || LOOSE_REACTION_RE.test(text);
const isReaction = (text) => !EXPLAINED_RE.test(text) && (REACTION_RE.test(text) || (LOOSE_REACTION_RE.test(text) && !LOOSE_EXPLAINED_RE.test(text)));
// Named with nothing around it, one of these is an allergy. The rest may be one more thing he likes.
const NOBODY_LIKES = new Set('GLUTEN SESAME DUST MOLD POLLEN GRASS LATEX BEES WASP ADHESIVE NICKEL SEASONAL PENICILLIN AMOXICILLIN SULFA'.split(' '));
// A bare name with the next thought run on ("Nuts Loves dinosaurs"), or run on after the last one ("lost his handbook bees").
const NAME_FIRST_RE = /^((?:[FAM]\d+ (?:(?:and|or) )?)+)(?:kid |child )?(?:K|R|loves|likes|enjoys|wants|needs|has|plays|goes|rides|wears|shy)\b|^((?:[FAM]\d+ (?:(?:and|or) )?)+)kid$/;
const LIKED_RE = /^(?:(?:K|N|R) )*(?:really |also )*(?:loves?|likes?|enjoys?|fears?|favorites?|hobby|hobbies|interests?|pets?|scared|afraid)\b/;
const NAME_LAST_RE = /\b(?:(?:asthma|adhd|eczema|autism|glasses|diabetic|shy)(?: (?:and|or))?|handbook|notebook|book|vest|soccer|baseball|basketball|football|camp|church|club|friends|photos|homework|verses|inhaler|up|N) ((?:[FAM]\d+(?: (?:and|or) )?)+)$/;

module.exports = function makeNet({ findItems, isName, isPet, isMedicine, isJoke, relative, generic }) {
  const REL_RE = new RegExp(`^${relative}$`), HIS_RE = new RegExp(`\\bhis ${relative}\\b`), HER_RE = new RegExp(`\\bher ${relative}\\b`);
  const DROPPED = new Set('a an the my our their his very really super totally completely severely deathly highly pretty quite big always actually known any all some of currently own little older younger baby oldest youngest food'.split(' '));

  // The note in a short alphabet: F12 a food, A12 an animal, M12 a medicine (12 = where it is
  // in `named`), R a relative, K the child, N somebody's name, "." an end, ":" also "?" and "-".
  function spell(text) {
    const named = [], sure = new Set(), out = [];
    // "His cousin is with us and she is allergic": a boy's note, so "she" is the cousin.
    const other = HIS_RE.test(text) && !/\bher\b/.test(text) ? 'she' : HER_RE.test(text) && !/\bhis\b/.test(text) ? 'he' : '';
    for (const run of text.replace(/[:;] ?-? ?\)/g, '. ').replace(/ - |[?=]/g, ' : ').replace(/[/&+]/g, ' or ').match(/[a-z0-9]+(?: [a-z0-9]+)*|EXCEPT|[^a-z0-9\s]|\n/g) || []) {
      if (!/^[a-z0-9]/.test(run)) { out.push(/^[:,]$|EXCEPT/.test(run) ? run : '.'); continue; }
      const list = run.split(' '), all = findItems(list).items, items = all.filter(i => i.tier !== 'listed' && i.tier !== 'instead' && !/^(?:stung|bitten|stings?)$/.test(list.slice(i.at, i.end).join(' ')));
      for (let i = 0; i < list.length;) {
        const w = list[i], here = items.filter(k => k.at === i);
        if (w === 'only' && all.some(k => k.at === i + 1 && k.tier === 'instead')) { i = all.find(k => k.at === i + 1).end; continue; }      // "no milk, only almond milk"
        if (here.length) {
          out.push((here.every(k => isMedicine(k)) ? 'M' : here.every(k => isPet(k, list)) && !/^(?:dander|hair|fur)$/.test(list[here[0].end - 1]) ? 'A' : 'F') + named.length);
          const name = list.slice(i, here[0].end).join(' ');
          if (/(?:celiac|allergy)$/.test(name) || (DIAGNOSIS_RE.test(name) && list[here[0].end] !== 'allergy')) out.push('allergy');
          if (here.some(k => k.tier === 'alone' || NOBODY_LIKES.has(k.token)) || /(?:dander|hair|fur)$/.test(name)) sure.add(named.length);
          named.push(here.map(k => k.token));
          i = here[0].end; continue;
        }
        i++;
        if (/^(?:diet|dietary|food|eating)$/.test(w) && /^(?:restrictions?|issues?|problems?|limitations?|concerns?|needs)$/.test(list[i])) { out.push('dietary'); continue; }
        if (/^foods?$/.test(w) && list[i - 2] === 'with' && /^(?:issues?|problems?|trouble)$/.test(list[i - 3])) { out.push('dietary issues'); continue; }      // "has issues with food"
        if (w === 'twin' && /^(?:his|her)$/.test(list[i - 2])) out.push('R');
        else if (REL_RE.test(w)) out.push('R');
        else if (w === 'her' && list[i] && (REL_RE.test(list[i]) || DROPPED.has(list[i]) || items.some(k => k.at === i))) continue;
        else if (DROPPED.has(w)) continue;
        else if (w === other) out.push('R');
        else if (/^(?:he|she|him|her|they|child|kids|son|daughter|we|i|you)$/.test(w)) out.push('K');
        else out.push(w !== 'aname' && !isJoke(w) && !SHAPE_WORDS.has(w) && isName(w) && !HINT_RE.test(w) && !EVERYDAY_RE.test(w) ? 'N' : w);
      }
    }
    const said = out.join(' ').replace(/:(?: \.)+/g, ':').replace(/(\d) \. free\b/g, '$1 free .').replace(/(\d) \. (?=goes (?:right|straight) through)/g, '$1 ')
      .replace(/\bso (?:is|are|was|does|do|did|has|have|will|might|may) (?=[KN]\b)/g, 'shares ').replace(/\b([KN]) as (?:well|N)\b/g, 'shares $1');      // "Mom is allergic to nuts and so is Theo"
    return { said, named, sure };
  }

  // == The plain quiet shapes ================================================
  const LIST = '(?:A\\d+ (?=A)|[FAM]\\d+(?: ,)?(?: (?:and|or))*(?<=[,dr]) )*[FAM]\\d+';
  // The same where what comes next must not be said of the last one: "loves milk, eggs make him sick"
  const FOODS = `${LIST}(?!\\d| (?:is|are|ok|okay|fine|yes|no$|goes (?:right|straight)|makes?|gives?|turns?|causes?|bad|severe|allergy|allergic|intolerant|sensitivity|free|: (?:no|yes|ok|okay|fine|y|n))\\b)`;
  const WHO = '(?:(?:both )?[KN](?: (?:and|or) [KNR])*|both(?! [KN]))', REL = '(?:both )?R(?: N)?(?:(?: ,)? (?:and|or) [RK](?: N)?)*(?: both)?';
  const HOW = '(?:(?:real|reported|special|needs|dietary|drug|medicine|medication|meds|medical|seasonal|environmental|other|major|health|issues?|or|and|,|serious|new|anything|else|asthma|kind|types?) ){0,8}';
  const ILL = '(?:allergy|allergic|intolerant|sensitivity|reactions?|reacts?|celiac|anaphylactic|hives|epipen)';
  const ENDS_ILL_RE = new RegExp(`${ILL}$`);
  // A word that may stand inside a shape: never a person, never one that turns the meaning.
  const WORD = `(?!(?:${HARD.join('|')}|no|not|never|cannot|without|free|EXCEPT|unless|until|if|only|needs?|requires?|bad|sick|makes?|turns?|says?|stops?|off|away|it|them|same|too|also|concerns?|worr\\w*|watch|keeps?|tested|now|like|for|wants?|but|so|because|shares)\\b)[a-z0-9]+`, PLAIN = `(?:${WORD} )`;
  const END = '(?= (?:[.,:]|and|but|because|so|just)(?: |$)| [a-zN]+(?: [a-z]+)? :|$)';
  // Nothing in a shape repeats more often than in a real sentence: a long note stays quick to read.
  const sticky = (shape) => new RegExp(`(?:${shape})(?= |$)`.replace(/\)\*/g, '){0,20}').replace(/\)\+/g, '){1,20}'), 'y');
  const SHAPES = [
    // It is said that there is none: "no nut or egg allergy", "not allergic to milk", "Allergies: none", "eggs don't bother him"
    ['none', `(?:(?:${WHO}|${REL}) )?(?:(?:has|have|had|is|are|was|does|do|there|with|be) )*(?:no|not|never|without|denies|clear|free|zero|neither [KN] nor [KNR])(?: (?:have|had|has|been|be|know|aware|diagnosed|with|to|tiene|history|signs?|of))* ${HOW}(?:${LIST} allergy (?:, )?(?:or|and) )*(?:${LIST} )?${HOW}(?:allergic )?(?:allergy|dietary (?:issues?|problems?|needs|limitations?)|restrictions?|conditions?|concerns?|reactions?)(?: ${HOW}to (?:${FOODS}|anything))?(?: any ?more)?(?: (?:or|and) (?:allergy|dietary [a-z]+))*`],
    ['none', `(?:${WHO} )?(?:(?:is|are|was|does|has|have|be|been) )*(?:not|never|neither|no)(?: (?:is|are|be|been|K))* (?:allergic|intolerant|reacts?)(?: to ${HOW}(?:(?:${FOODS})(?: (?:or|and) (?:anything|other) (?:else|things?))?|anything))?`],
    ['none', `(?:(?:is K )?allergic to ${LIST}|(?:${LIST} )?${HOW}allergy(?: to ${LIST})?(?: or (?:medical|medications?|meds|medicines?))?|dietary [a-z]+|epipen)(?: test)?(?: came| back)* (?:[:.] )?(?:none|no|n|not|negative|nil|zero|nope|clear|ruled out)(?: (?:known|needed|that K know|at this time))?${END}`],
    // Said twice: "n/a no allergies", "nope no known allergies"
    ['none', `(?<!\\d |is )(?:none|nope|nah|nil|nothing|no)(?= (?:no|not) ${HOW}(?:allergy|allergic))`],
    ['none', `no worries|(?:none|nope|nil|nothing)(?: known| reported| listed| noted| at present| that K know)?${END}|as now|allergy free|(?:(?:does )?not need|no) epipen(?: needed)?|no R|R (?:is here|comes) too|fine now|never (?:been )?(?:stung|bitten)|negated by test|neither (?:is|does|has|can) (?:${WHO}|R)`],
    ['none', `(?:(?:${WHO}|has|have|had) )*(?:(?:no|never|not)(?: had| have)? (?:problems?|issues?|trouble) with|(?:tested )?negative for) (?:${FOODS}|${LIST} allergy)|(?:doctor )?ruled out ${LIST}(?: allergy)?|${LIST} (?:(?:does|do) not bother K|(?:is|are) (?:no|not) problem)`],
    // Somebody else's: "Mom is allergic to cats", "his brother's nut allergy is severe", "Sister: eggs", "our dog has a milk allergy"
    ['theirs', `${REL} : (?:(?:is )?allergic to |cannot (?:have|eat) )?${LIST}(?: allergy)?(?: is)?(?: severe| bad)?(?! (?:and|or|,) [FAM]\\d)${END}`],
    ['theirs', `(?:only )?${REL}(?: who)? (?:is|are|was|were|has|have|had|cannot|gets|carries|takes|loves|likes|hates|eats|works|makes|keeps|sneezes|drives|with|allergic|allergy is|epipen|${LIST} allergy)(?: (?:have|eat|drink|both|bad|severe|for|${ILL}|${LIST}(?!\\d| goes)|${WORD}))*|epipen is R`],
    ['theirs', `A\\d+ (?:is|has|cannot) (?:have ${LIST}|allergic to ${LIST}|${LIST} allergy)`],
    // A house where it is kept away for somebody else
    ['theirs', `(?:K |family |is |are |keep )*(?:avoid |no |eat )?${LIST}(?: free)?(?: house| (?:at|in) (?:K )?(?:home|house)| because (?:K have )?R)(?: because (?:K$|(?:K have )?R))?`],
    // Liked or eaten: "loves cheese", "shrimp, loves it", "his favorite food is shrimp"
    ['fine', `(?:(?:${WHO}|R) )?(?:(?:also|does|will|used|to|like|and) )*(?:loves?|loved|likes?|liked|enjoys?|(?:is )?(?:crazy|wild|mad) about|eats?|ate|drinks?|adores?|collects?|rides?|raises?|favorites?|interests?|fan|into|brings?|brought)(?: :| EXCEPT(?= A))? ${PLAIN}{0,4}?${FOODS}`],
    ['fine', `${LIST} (?:(?:N|${WORD}) ){0,4}[,.] (?:loves|likes|enjoys) (?:it|them)|${LIST} is only thing K (?:eats|likes)|(?:K )?only (?:eats|likes) ${LIST}(?: (?:nuggets|pizza|N))?${END}|(?:K )?(?:got |was )?stung(?: by [FA]\\d+)?(?: ${WORD}){0,4}(?: ,| but)?(?: K)?(?: was)? fine(?: now)?`],
    // Said to be all right: "milk is fine", "can have eggs"
    ['fine', `(?:${LIST}|[FAM]\\d+ :)(?:(?: ${WORD}){0,2} (?:is|are))? (?:ok|okay|fine|alright|good|allowed|favorites?)|(?:(?:${WHO}|R) )?(?:can|may) (?:have|eat|drink) (?:${PLAIN}{0,2}?${FOODS}|anything|everything|whatever)`],
    // Only a taste or a fear: "does not like eggs", "scared of bees", "no eggs, he hates them"
    ['fine', `(?:${WHO} )?(?:(?:does|do|did|will|just) )*(?:hates?|dislikes?|scared|afraid|not (?:like|care for))(?: of| :)? ${LIST}|(?:${WHO} )?(?:is )?nervous around A\\d+`],
    ['fine', `(?:(?:please|does|do|did|will|just|${WHO}) )*(?:no|not|refuses?)(?: (?:to|eat|drink|touch|give|K))* ${LIST}(?: please)?(?: [.,])*(?: (?:because|K|N|is|just|does))* (?:picky|hates|(?:no|not) (?:like|allergy|allergic)|religious)(?: (?:it|them))?`],
    ['fine', `(?:picky|vegetarian|vegan)(?: [,.]| and)?(?: K)? (?:(?:will|does) not eat|no) ${LIST}`],
    // At home: "has two dogs", "no cats at home", "lives on a farm with goats"
    ['home', `(?:(?:[KNR]|both|and|does|do) )*(?:(?:no|not|one|two|three|\\d+|has|have|had|pets?(?: :)?|got|owns?|lives?|with|on|farm|ranch|and) )+A\\d+(?:(?: ,)?(?: (?:and|or|no|one|two|three|\\d+))* A\\d+)*(?!\\d| (?:allerg|(?:is|are|makes?|gives?|not)\\b))(?: (?:in|at) (?:K )?(?:home|house))?`],
    ['home', `A\\d+(?: (?:and|or) A\\d+)* (?:is |are )?(?:no go )?(?:in|at) (?:K )?(?:home|house)`],
    // What helps him, or is on him: "takes ibuprofen for headaches", "Benadryl in his bag"
    ['fine', `(?:(?:${WHO}|R) )?(?:(?:takes?|taking|on|uses?|gave|gives?|had|took|(?:meds|medications?)(?: :)?) )+(?:K )?${PLAIN}{0,2}?M\\d+(?![^.,]*[FA]\\d)`],
    ['fine', `M\\d+(?: (?:for|until|if|when|because|daily|prn|in|helps|inhaler|\\d\\w*)(?: [a-zKN]+){0,5})(?![^.,]*[FA]\\d)|wears [FAM]\\d+(?: (?:N|on|over|eye|knee|arm|leg|hand|finger|foot))*`],
    ['fine', `allergic to [a-z]+(?: ,)? (?:lol|haha|ha ha|ha)|asthma ,|(?:does|do) not mind ${FOODS}|will not stop talking(?: about (?:it|them))?|keep K with R|not allowed (?:on|in) (?:facebook|social media|stairs|stage|street|parking lot)|service A\\d+ ok`],
    ['fine', `(?:it is )?(?:ok|okay|fine) (?:to|for K to) (?:give|have|take|use)(?: K)? ${FOODS}|(?:${WHO} )?prefers? [a-zN]+ (?:to|over) ${FOODS}|(?:${WHO} )?likes EXCEPT F\\d+`],
    // Not about the animal at all, or only a wish: "sick as a dog", "cat got her tongue", "wants a dog so bad"
    ['home', `[a-z]+ as A\\d+(?![^.,]*[FA]\\d)|A\\d+ got (?:K )?tongue`], ['fine', `(?:${WHO} )?wants A\\d+(?: so (?:bad|badly|much)|${END})`],
  ].map(([kind, shape]) => [kind, sticky(shape)]);

  // After somebody else's, or none: the child is set apart. "He does not", "not her", "Ella can have them".
  const NOT_HIM_RE = sticky(`(?:(?:just|and|only) )*(?:not ${WHO}|(?:${WHO} )(?:(?::|is|does|has|have|are|do) )*(?:not|none|no|fine|ok|okay|good|(?:tested )?negative)(?: (?:[FAM]\\d+|allergic|have|it|them|that|one|either|allergy))*|(?:${WHO} )?(?:can|may)(?: (?:have|eat|it|them|anything|everything|whatever|K|wants|too))*|${WHO} (?:eats|drinks|loves) (?:it|them|whatever|anything|everything)(?: K wants)?(?: ${WORD}){0,3}|no(?:ne|t)? (?:allergy for )?${WHO}(?: (?:is|does|do|are|has))?|R (?:is|does|has) (?:too|not)|K know|K (?:do|does) not (?:keep|have) (?:it|them|any) (?:in|at) (?:K )?(?:home|house)|(?:please )?no [FAM]\\d+ (?:near|around) them)${END}`);
  // After a food he likes: "loves them", "Theo does not", "if that is ok"
  const LIKES_IT_RE = sticky(`(?:${WHO} )?(?:just )?(?:does not like (?:it|them)|(?:loves|likes|eats|enjoys|hates) (?:it|them|those)|picky|(?:nervous|scared|afraid) (?:around|of) them|N does not|keep them close|${PLAIN}{0,4}if that ?s? (?:is )?ok)${END}`);
  const SHAPE_WORDS = new Set([...SHAPES.map(([, re]) => re), NOT_HIM_RE, LIKES_IT_RE, LIKED_RE, LOOSE_REACTION_RE, LOOSE_EXPLAINED_RE].map(re => re.source).join(' ').replace(/([a-z]+)s\?/g, '$1 $&').match(/[a-z]{2,}/g));      // never read as somebody's name
  const JOINS_RE = /(?:[.,:]|and|but|so|because)(?= |$)/y;
  const matches = (re, text, at) => { re.lastIndex = at; const m = re.exec(text); return m ? m[0].length : 0; };

  // `text` is the note as the reader tidied it. [] = the silence is earned.
  return function lookAgain(text, note) {
    const { said, named, sure } = spell(text);
    const isSure = (part, unloved) => (part.match(/[FAM]\d+/g) || []).every(f => sure.has(+f.slice(1)) && (!unloved || named[+f.slice(1)].some(t => NOBODY_LIKES.has(t))));
    const foodsIn = (part) => (part.match(/[FAM]\d+/g) || []).flatMap(f => named[+f.slice(1)]);
    if (!named.length && !ALLERGY_RE.test(said) && !hasReaction(said)) return [];

    const isUnloved = (t) => NOBODY_LIKES.has(t) && t !== 'BEES' && t !== 'WASP';      // those two he may well like

    let before = '', likes = false, chatty = false;      // the last quiet shape was a like; it was a relative's and went on to other things
    const byChance = (t) => isUnloved(t) || (t === 'NUTS' && !likes);      // named after a comma, it is not one more of those

    const signs = new Set();
    let left = '', kind = '', near = [], waiting = false, glued = false, listing = false, liked = false, illness = false, theyAreIll = false;      // the leftover, the last quiet shape, the foods last named
    const found = (foods) => { for (const t of foods) signs.add(t); };
    // The end of a leftover: is there a warning in it?
    const settle = (heading, joined) => {
      const rest = left.trim().replace(/([FAM]\d+ (?:on|in|at)(?: [a-z]+)?) [FAM]\d+/g, '$1'), foods = foodsIn(rest);
      left = '';
      if (foods.length) { if (waiting) found(foods); waiting = false; }
      if (foods.length && (glued || (/M\d/.test(rest) && /[FA]\d/.test(rest)) || /\b(?:ok|okay|fine)\b/.test(rest))) found(foods);      // "no food allergies bee stings", "Benadryl for nuts"
      glued = false;
      // A bare name: "Nuts Loves dinosaurs", "Loves camp, mold and dust", "lost his handbook bees!!"
      const first = NAME_FIRST_RE.exec(rest), last = NAME_LAST_RE.exec(rest);
      if (foods.length && (!listing || ((/fine|home/.test(kind) || (kind === 'theirs' && chatty)) && foods.every(byChance))) && !(liked && joined) && (/^(?:[FAM]\d+(?: (?:and|or))* ?)+$/.test(rest) ? (isSure(rest) || (illness && !/[AM]\d/.test(rest))) && !heading : first ? !/A\d/.test(first[1] || first[2]) : last && isSure(last[1], /N [FAM][^N]*$/.test(rest)))) found(foods);
      if (rest && !foods.length) listing = heading && LIKED_RE.test(rest);
      if (rest) { liked = LIKED_RE.test(rest); illness = /\b(?:asthma|adhd|eczema|diabetes)$/.test(rest); }
      if (!near.length && /\bstung\b/.test(rest)) near = ['BEES'];
      // "Mom has a nut allergy, Ella seems to be next": more about the child, and not plainly set apart
      const next = kind === 'theirs' && /^[KN] .*(?:N|[a-z]{3})/.test(rest) && !EVERYDAY_RE.test(rest);
      if (kind === 'theirs' && theyAreIll && /^shares /.test(rest)) { found(near); if (foods.length) near = foods; return; }
      // A reaction to something not on any list. "Spins too fast, makes her sick": what came before may explain it.
      // Beside a pet or a relative's food it prints as well: "Mom is allergic to nuts, juice gives him a rash".
      if ((!named.length || (!foods.length && /home|theirs/.test(kind) && /^(?!(?:K|it|that|they|them|those|these|both|also)\b)[a-zN]+ (?:[a-zN]+ )?(?:makes?|made|gives?|gave|causes?|upsets?)\b/.test(rest))) && isReaction(/^(?:makes?|made|gives?|gave|gets?) /.test(rest) ? before + rest : rest)) signs.add(generic);
      if (rest) before = rest.replace(/^R\b/, '') + ' ';
      if (rest && (next || HINT_RE.test(rest))) {
        const about = foods.length ? foods : near;
        if (foods.length || HARD_RE.test(rest) || (kind !== 'home' && (!EVERYDAY_RE.test(rest) || ABOUT_FOOD_RE.test(rest)))) {
          if (about.length && (foods.length || !heading || isReaction(rest))) found(about);
          else if (named.length || (heading && ALLERGY_RE.test(rest))) waiting = true;                            // "never again: nuts", "Allergies: ..."
          else if (ALLERGY_RE.test(rest) && !rest.split(' ').some(isJoke)) signs.add(generic);
        }
      }
      if (foods.length) { near = foods; kind = ''; }
    };
    let and = false;      // the last cut was a plain "and": "loves butterflies and bees"
    for (let at = 0; at < said.length;) {
      if (said[at] === ' ') { at++; continue; }
      const cut = matches(JOINS_RE, said, at);
      if (cut) { glued = glued && !!left; settle(said[at] === ':', and); and = said.startsWith('and', at); at += cut; continue; }
      if (!HINT_RE.test(left)) {
        let size = kind === 'theirs' || kind === 'none' ? matches(NOT_HIM_RE, said, at) : 0;
        if (!size && (kind === 'fine' || kind === 'none')) size = matches(LIKES_IT_RE, said, at);
        for (const [k, re] of size ? [] : SHAPES) {
          size = matches(re, said, at);
          if (!size) continue;
          const foods = foodsIn(said.slice(at, at + size));
          if (/EXCEPT F\d+$/.test(said.slice(at, at + size)) && !foods.every(t => t === generic)) { size = 0; continue; }      // "likes everything but peas" is taste, "but eggs" may not be
          if (foods.length) { if (waiting) found(foods); waiting = false; near = foods; }
          if (k === 'theirs' && foods.length && /\balso\b/i.test(note)) found(foods);           // "his sister is also allergic"
          const shape = said.slice(at, at + size);
          if (k === 'none' && !/^no dietary/.test(shape)) waiting = false;      // "Allergies: no known allergies"
          likes = /\b(?:loves?|loved|likes?|liked|enjoys?|about|eats?|ate|drinks?|adores?|favorites?|interests?|fan|into|can|may|brings?)\b/.test(shape) && !/\bcolou?r\b/.test(shape);
          if (k === 'fine' && / , /.test(shape)) found(foodsIn(shape.slice(shape.indexOf(' , '))).filter(byChance));      // "Loves cheese, latex", "scared of dogs, nuts"
          chatty = k === 'theirs' && /[a-z]$/.test(shape) && !ENDS_ILL_RE.test(shape);
          theyAreIll = k === 'theirs' && !/ (?:loves|likes|eats|makes|works|keeps|drives) /.test(shape);
          kind = k; break;
        }
        if (size) { if (left) { const now = kind; settle(false, and); kind = now; } glued = kind === 'none'; listing = /[FAM]\d/.test(said.slice(at, at + size)); at += size; continue; }
      }
      const next = said.indexOf(' ', at), end = next < 0 ? said.length : next;
      left += said.slice(at, end) + ' ';
      at = end;
    }
    settle(false, and);
    if (waiting) signs.add(generic);
    return [...signs];
  };
};
