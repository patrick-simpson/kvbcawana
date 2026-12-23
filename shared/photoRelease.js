// @ts-check
// Who may not be photographed (owner 2026-12-02: "What kids in trek can't have
// their photo taken?", then a page that lists them). Pure, no imports: the sync
// Worker (worker/src/photos.js) reads the roster export with it.
//
// The SAME rule as the name tags' crossed-out camera, which is the print
// server's (printer/print-server/server/eligibility.js parseNoPhoto/noPhotoFor,
// clubbers.js normalizeHeader): an explicit "no" in EITHER release column
// ("Photo Release?" or "Med Release?": KVB records the media release under
// "Med Release?"), read generously, because a consent flag must fail toward
// protection. Since 2026-12-16 (owner: "If a child has unknown for their media
// release, that should be assumed no"; blank counts as unknown) ONLY A CLEAR
// YES allows photos: a child is listed unless some release column reads as
// yes and none reads as no (photosAllowed). A walk-in the roster does not
// list gets the camera on the tag too (owner 2026-12-16), but this page reads
// the roster, so it cannot list them. A test
// (worker/test/photos.test.js) runs both copies over the same values, so the
// page and the tags can never disagree.

const NO_PHOTO_UNKNOWN = /^(\?|n\/?a|na|none given|not asked|not answered|unknown|unk|pending|tbd|not sure|maybe)$/i;
const NO_PHOTO_NEGATIVE = new RegExp([
  '^(n|no|nope|none|false|0|f|nein|non|declined?|denied|deny|refused?|withheld|withhold)(?![a-z])',
  '\\b(not?[ -]?(signed|granted|permitted|allowed|approved|returned|received|on file|consented)|unsigned|opt(ed)?[ -]?out|do(es)? ?not|don\'t|no ?photo\\w*|no ?pic\\w*|no ?media|no ?video|no ?release|no ?consent|no ?permission|declin\\w*|refus\\w*|denied|withh\\w*)',
].join('|'), 'i');
// A refusal need not stand first: "mom said no", "Yes for med, no for photo", "never", "yes
// (dad says no)". So one of these words anywhere is a no, once the few phrases that refuse
// nothing are out of the way ("Yes, no restrictions").
const REFUSED_ANYWHERE = /\b(?:no|not|never|nope|nah|nay|nunca|cannot|without|w\/o|(?:don|doesn|didn|can|won|isn|aren|wasn|shouldn|wouldn|hasn|haven)['\u2019 ]?t|negative|unauthori[sz]ed|forbid\w*|prohibit\w*|revoked?|withdr[ae]wn?|rescind\w*|cancel\w*|reject\w*|object(?:s|ed)?|disapprove[sd]?|disallow(?:s|ed)?|against|n (?:for|to|on)|(?:photos?|pictures?|pics?|media|video|online|facebook|website) ?[:=-]? ?n)\b(?!\/a)/i;
const REFUSES_NOTHING = /\b(?:no|not|without)(?: any)? (?:restrictions?|limits?|limitations?|conditions?|problems?|issues?|concerns?|objections?|exceptions?|worries|allergies|medications?|medicines?|expiration|asked|answered|required)\b/gi;

/** Does one release value read as an explicit "no"? @param {unknown} value */
export function parseNoPhoto(value) {
  const v = String(value == null ? '' : value).trim();
  if (!v || NO_PHOTO_UNKNOWN.test(v)) return false;
  return NO_PHOTO_NEGATIVE.test(v) || REFUSED_ANYWHERE.test(v.replace(REFUSES_NOTHING, ' '));
}

// A 1 is a yes only alone: "1/2026" and "1 Sept" are dates, not answers.
const YES_RELEASE = /^(y|yes|yep|true|1(?:\.0)?$|t|ok|okay|signed|granted|approved|on file|received|consented?|allowed|permitted)(?![a-z])/i;
const YES_AGAIN = /\b(yes|ok|okay|signed|granted|approved|on file|received|consented?|allowed|permitted)\b/gi;   // "Yes - signed"
// 9/1/2026, 2026-09-01, 8/2026, 2026/2027, Sept 1, 1 Sept 2026, 2026; never 1/0 or 00/00/0000.
const RELEASE_DATE = /(?<![\d/.-])0{0,3}[1-9]\d{0,3}[/.-]0{0,3}[1-9]\d{0,3}(?:[/.-]\d{1,4})?(?![\d/])|\b(?:\d{1,2} )?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?: (?:\d{1,2}(?:st|nd|rd|th)?(?:,? 20\d\d)?|20\d\d))?\b|\b20\d\d\b/gi;
const RELEASE_TIME = /\b\d{1,2}:\d\d(?::\d\d)?(?:\.\d+)?(?: ?(?:am|pm|z)\b)?/gi;
// Words that take nothing back: who signed it, that there is a form, "all", "please". Never
// a word that can narrow it ("only", "but", "not", "for", a place) or a name.
// "Received by mom" alone may mean that the blank form reached them, so it is no yes.
const SIGNED_BY = /\b(signed|granted|approved|returned|(?<!^)received|consented?)\b([^a-z]*)\bby (?:(?:his|her|a|the) )?(?:mom|mother|dad|father|parents?|guardian)\b/gi;
const NOTHING_TAKEN_BACK = /\b(?:(?:for|to) (?:all )?(?:photos?|pictures?|photograph)|(?:full|photo|media) release|all media|all|both|photos?|pictures?|forms?|returned|dated|renewed|since|on(?= *$)|and|please|thank you|thanks|fall|spring|school year)\b|[&/\u2713\u2714]/gi;

/**
 * Does one release value read as a clear "yes"? After the yes word only a date,
 * punctuation, another yes word or a word that takes nothing back may stand ("Yes - signed
 * by mom 9/1/2026", "Yes 2026/2027"); with anything else beside it ("Yes/No", "yes?", "on file - see mom") it is not one.
 * @param {unknown} value
 */
export function parseYesRelease(value) {
  const v = String(value == null ? '' : value).trim();
  if (!YES_RELEASE.test(v) || parseNoPhoto(v)) return false;
  const rest = v.replace(/(\d)T(?=\d\d:)/g, '$1 ').replace(SIGNED_BY, '$1$2').replace(YES_RELEASE, '')
    .replace(RELEASE_TIME, ' ').replace(RELEASE_DATE, ' ').replace(NOTHING_TAKEN_BACK, ' ').replace(YES_AGAIN, ' ');
  return /^[\s.,;:!()\u2013\u2014-]*$/.test(rest);
}

/** Photos only with a clear yes and no "no" anywhere. @param {unknown[]} values */
export function photosAllowed(values) {
  const list = Array.isArray(values) ? values : [];
  if (list.some(parseNoPhoto)) return false;
  return list.some(parseYesRelease);
}

/** A header as the print server compares it. @param {unknown} h */
const headerKey = (h) => String(h || '').toLowerCase().replace(/[_\s]+/g, ' ').replace(/[?!.:]+$/, '').trim();

/**
 * Which column a roster header is, for this list: 'photo' / 'med' (the two
 * release columns, exact names and the print server's shape match), 'id',
 * 'first', 'last', 'club', 'inactive', or null.
 * @param {unknown} raw
 */
export function columnOf(raw) {
  const k = headerKey(raw);
  if (k === 'med release' || k === 'medrelease' || k === 'medical release') return 'med';
  if (k === 'media release' || k === 'mediarelease' || k === 'photo release' || k === 'photo permission') return 'photo';
  if (/release|consent|permission|waiver/.test(k)) {
    if (/photo|picture|pictures|image|video|media/.test(k)) return 'photo';
    if (/\bmed\b|medical/.test(k)) return 'med';
  }
  if (k === 'clubber id' || k === 'clubberid') return 'id';
  if (k === 'first name') return 'first';
  if (k === 'last name') return 'last';
  if (k === 'club') return 'club';
  if (k === 'inactive') return 'inactive';
  return null;
}

/** TwoTimTwo's Inactive column: anything that reads as yes. @param {unknown} v */
export function isInactive(v) {
  return /^(y|yes|true|1|x|inactive)$/i.test(String(v == null ? '' : v).trim());
}

/**
 * @typedef {{ id: string, first: string, last: string, club: string }} NoPhotoKid
 */

/**
 * The active children who may not be photographed (no clear yes on file),
 * sorted by club then name. `total` is how many active children the roster
 * has; `columns` says whether a release column was found at all (none = every
 * child is listed, as every name tag then carries the camera).
 *
 * @param {{ header: string[], rows: string[][] }} roster
 * @returns {{ kids: NoPhotoKid[], total: number, columns: boolean }}
 */
export function noPhotoKids(roster) {
  const header = Array.isArray(roster?.header) ? roster.header : [];
  /** @type {Record<string, number[]>} */
  const at = {};
  header.forEach((h, i) => {
    const c = columnOf(h);
    if (c) (at[c] ||= []).push(i);
  });
  const cell = (row, c) => (at[c] ? String(row[at[c][0]] ?? '').trim() : '');
  const releases = [...(at.photo || []), ...(at.med || [])];
  /** @type {NoPhotoKid[]} */
  const kids = [];
  let total = 0;
  for (const row of Array.isArray(roster?.rows) ? roster.rows : []) {
    if (!Array.isArray(row)) continue;
    if (at.inactive && isInactive(cell(row, 'inactive'))) continue;
    total += 1;
    if (photosAllowed(releases.map((i) => row[i]))) continue;
    kids.push({ id: cell(row, 'id'), first: cell(row, 'first'), last: cell(row, 'last'), club: cell(row, 'club') });
  }
  kids.sort((a, b) => a.club.localeCompare(b.club) || a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
  return { kids, total, columns: releases.length > 0 };
}
