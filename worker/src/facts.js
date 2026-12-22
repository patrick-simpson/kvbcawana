// The facts in a text: its numbers, times, day and month names, links, addresses and picture
// lines. The writing helper (wording.js) asks the AI to leave them alone; this checks that it
// did, and works out what the AI really changed. Pure, and cheap (a Worker request has 10 ms).

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** Names long enough to know when they are misspelled ("Wensday" is Wednesday, and may be put right). */
const LONG = [...DAYS, ...MONTHS].filter((n) => n.length >= 6);
const SHORT_DAY = { mon: 'monday', tue: 'tuesday', tues: 'tuesday', wed: 'wednesday', thu: 'thursday', thur: 'thursday', thurs: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' };
const SHORT_MONTH = { jan: 'january', feb: 'february', mar: 'march', apr: 'april', jun: 'june', jul: 'july', aug: 'august', sep: 'september', sept: 'september', oct: 'october', nov: 'november', dec: 'december' };
/** Numbers written as words ("one" is left out: "one another"). */
const NUMBER = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90', hundred: '100', thousand: '1000', noon: 'noon', midnight: 'midnight' };

const LINK_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)[^\s<>"()]+|\b[\w-]+(?:\.[\w-]+)*\.(?:org|com|net|edu|gov)\b(?:\/[^\s<>"()]*)?/gi;
const PICTURE_RE = /\[picture:[^\]\n]*\]/gi;
const WORD_RE = /\d+|\p{L}[\p{L}'’]*/gu;

/** Letters to change to make one word the other, up to 2 (3 = more). @param {string} a @param {string} b */
function apart(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return Math.min(3, row[b.length]);
}

/** The day or month a word is, misspelled or not; '' when none, or when it could be two. @param {string} w lower case */
function dayOrMonth(w) {
  if (DAYS.includes(w) || (MONTHS.includes(w) && w !== 'may')) return w;
  if (w.length < 5) return '';
  const near = LONG.map((n) => ({ n, d: n[0] === w[0] ? apart(w, n) : 3 })).filter((x) => x.d < 3).sort((x, y) => x.d - y.d);
  return near.length && (near.length === 1 || near[0].d < near[1].d) ? near[0].n : '';
}

/**
 * The facts of a text, in order. The same fact written another way is the same: "6 PM" and
 * "6:00 p.m.", "Jan. 6" and "January 6", "1,000" and "1000", "six" and "6".
 * A short day name ("Wed") is a fact only with a capital, unless `anyCase` (see sameFacts).
 * @param {string} text @param {boolean} [anyCase] @returns {{ words: string[], links: string[] }}
 */
export function factsOf(text, anyCase = false) {
  /** @type {string[]} */
  const links = [];
  // A link's address is not case-sensitive, its path is: only the part before the first "/" (or "?", "#") is lowercased.
  const keep = (/** @type {string} */ s) => {
    const t = s.replace(/[.,;:!?]+$/, '').replace(/\s+/g, ' ');
    const cut = /^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/?#]*/i.exec(t)?.[0].length ?? 0;
    links.push(t.slice(0, cut).toLowerCase() + t.slice(cut));
    return ' ';
  };
  const rest = String(text || '').replace(PICTURE_RE, keep).replace(LINK_RE, keep)
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d):00(?!\d)/g, '$1')
    .replace(/(\d)\s*([ap])\.?\s?m\b\.?/gi, '$1 $2m ');
  /** @type {string[]} */
  const words = [];
  const all = rest.match(WORD_RE) || [];
  all.forEach((raw, i) => {
    if (/^\d/.test(raw)) { words.push(raw.replace(/^0+(?=\d)/, '')); return; }
    const w = raw.toLowerCase().replace(/['’]s$/, '');
    const digit = (/** @type {string|undefined} */ s) => /^\d/.test(s || '');
    if (Object.hasOwn(NUMBER, w)) words.push(NUMBER[/** @type {keyof typeof NUMBER} */ (w)]);
    else if ((w === 'am' || w === 'pm') && digit(all[i - 1])) words.push(w);
    // "may" and the short names are ordinary words too: only beside a number, or (a day) with a capital.
    else if (w === 'may') { if (digit(all[i + 1]) || digit(all[i - 1])) words.push('may'); }
    else if (Object.hasOwn(SHORT_MONTH, w)) { if (digit(all[i + 1]) || digit(all[i - 1])) words.push(SHORT_MONTH[/** @type {keyof typeof SHORT_MONTH} */ (w)]); }
    else if (Object.hasOwn(SHORT_DAY, w)) { if (anyCase || /^\p{Lu}/u.test(raw)) words.push(SHORT_DAY[/** @type {keyof typeof SHORT_DAY} */ (w)]); }
    else { const name = dayOrMonth(w); if (name) words.push(name); }
  });
  return { words, links };
}

/** A correction kept every fact, in order. A day or month name may change its capitals ("wed" to "Wed"), nothing else of it. @param {string} before @param {string} after */
export function sameFacts(before, after) {
  const same = (/** @type {boolean} */ anyCase) => {
    const a = factsOf(before, anyCase), b = factsOf(after, anyCase);
    return a.words.join('\n') === b.words.join('\n') && a.links.join('\n') === b.links.join('\n');
  };
  return same(false) || same(true);
}

/** Another way to say it may leave a fact out, never change one or bring one in. @param {string} known everything that was given @param {string} said */
export function noNewFact(known, said) {
  const a = factsOf(known), b = factsOf(said);
  return b.words.every((w) => a.words.includes(w)) && b.links.every((l) => a.links.includes(l));
}

/** How far ahead the two texts are searched for the place they meet again. */
const AHEAD = 14;

/**
 * What changed between two texts, a few words each: "recieve -> receive".
 * @param {string} before @param {string} after @returns {string[]}
 */
export function fixesOf(before, after) {
  const a = String(before || '').split(/\s+/).filter(Boolean), b = String(after || '').split(/\s+/).filter(Boolean);
  /** @type {string[]} */
  const out = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && a[i] === b[j]) { i += 1; j += 1; continue; }
    // The nearest place they agree again: as many words on as on the other side, or two agreeing in a row, or both ends.
    let x = a.length - i, y = b.length - j;
    search: for (let far = 1; far <= AHEAD * 2; far += 1) {
      for (let p = Math.max(0, far - AHEAD); p <= Math.min(far, AHEAD); p += 1) {
        const m = i + p, n = j + far - p;
        if (m > a.length || n > b.length) continue;
        const done = m === a.length && n === b.length;
        if (done || (m < a.length && a[m] === b[n] && (m - i === n - j || a[m + 1] === b[n + 1]))) { x = p; y = far - p; break search; }
      }
    }
    const was = a.slice(i, i + x).join(' '), now = b.slice(j, j + y).join(' ');
    out.push(!was ? `added: ${now}` : !now ? `taken out: ${was}` : `${was} -> ${now}`);
    i += x; j += y;
  }
  return out;
}
