// No photos: the page's pure parts (tests: site/test/photos.test.mjs).

/** The clubs youngest first; anything else after them, alphabetical. */
export const CLUB_ORDER = Object.freeze(['Puggles', 'Cubbies', 'Sparks', 'T&T', 'Trek', 'Journey']);

/** A club's kit key, for its plate colour and the filter. @param {string} club */
export function clubKey(club) {
  const c = String(club || '').toLowerCase();
  if (c.includes('pug')) return 'puggles';
  if (c.includes('cub')) return 'cubbies';
  if (c.includes('spark')) return 'sparks';
  if (c.includes('t&t') || c.includes('tnt') || c.includes('truth')) return 'tnt';
  if (c.includes('trek')) return 'trek';
  if (c.includes('journey')) return 'journey';
  return '';
}

/**
 * The children by club, youngest club first, each by last then first name.
 * @param {{ id: string, first: string, last: string, club: string }[]} kids
 */
export function byClub(kids) {
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  for (const k of kids || []) {
    const club = String(k.club || 'No club');
    if (!groups.has(club)) groups.set(club, []);
    groups.get(club).push(k);
  }
  const rank = (c) => { const i = CLUB_ORDER.findIndex((x) => clubKey(x) === clubKey(c) && clubKey(c)); return i < 0 ? 99 : i; };
  return [...groups.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([club, list]) => ({
      club,
      key: clubKey(club),
      kids: list.slice().sort((a, b) => `${a.last} ${a.first}`.localeCompare(`${b.last} ${b.first}`)),
    }));
}

/**
 * The ids of children checked in tonight and not checked out, from the desk
 * roster's answer (GET /v1/desk/roster), or null when tonight is not a club
 * night (a test day) or the answer is unusable.
 * @param {any} roster
 * @returns {Set<string>|null}
 */
export function hereTonight(roster) {
  if (!roster || roster.testDay || !Array.isArray(roster.kids)) return null;
  return new Set(roster.kids.filter((k) => k && k.checkedIn === true && k.checkedOut !== true).map((k) => String(k.clubberId)));
}

/**
 * What the list shows: every no-photo child, or only those here tonight, in
 * one club or all.
 * @param {{ id: string, club: string }[]} kids
 * @param {{ club: string, here: Set<string>|null }} view club '' = every club
 */
export function shown(kids, { club, here }) {
  return (kids || []).filter((k) => (!club || clubKey(k.club) === club) && (!here || here.has(String(k.id))));
}

/**
 * The line under the title.
 * @param {{ readAt: string|null, total?: number, columns?: boolean, waiting?: boolean }} list
 * @param {number} count how many are shown
 * @param {{ tonight: boolean, club: string }} view
 */
export function summaryWords(list, count, view) {
  if (list.waiting || !list.readAt) return 'The roster has not been read yet. Try again in a few minutes.';
  if (list.columns === false) return 'The roster has no photo release column, so every child is treated as no photos. Check the export in the registration system.';
  const who = view.tonight ? 'here tonight' : 'enrolled';
  if (!count) return view.club ? `No one in this club ${who} is marked no photos.` : `No one ${who} is marked no photos.`;
  return `${count} ${count === 1 ? 'child' : 'children'} ${who} ${count === 1 ? 'is' : 'are'} marked no photos.`;
}

/** "Roster read 2:15 PM" or, on another day, "Roster read Tuesday, December 8 at 5:04 AM" (it can be two weeks old). @param {string|null} iso @param {Date} [now] */
export function readWords(iso, now = new Date()) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const sameDay = d.toDateString() === now.toDateString();
  return `Roster read ${sameDay ? '' : `${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} at `}${time}`;
}
