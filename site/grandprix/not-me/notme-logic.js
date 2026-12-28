// "This wasn't me" page (owner 2026-12-12): the pure parts. The link is
// /grandprix/not-me/#<id>.<token>.<key>; the page reads it, takes it out of the address and asks
// the Worker (POST /v1/grandprix/not-me, worker/src/gpnotme.js) what it would cancel.

const B64 = /^[A-Za-z0-9_-]+$/;

/** The link's parts, or null. @param {string} hash location.hash @returns {{ id: string, token: string, key: string } | null} */
export function parseHash(hash) {
  const s = String(hash || '').replace(/^#/, '');
  const parts = s.split('.');
  if (parts.length !== 3) return null;
  const [id, token, key] = parts;
  if (id.length !== 22 || token.length !== 43 || key.length !== 43) return null;
  if (![id, token, key].every((p) => B64.test(p))) return null;
  return { id, token, key };
}

/** "Car #12 · Junior league" or "Car number given at check-in". @param {{ n: number | null, league: string }} car */
export function carWords(car) {
  if (!car || car.n == null) return 'Car number given at check-in';
  const league = { junior: 'Junior', senior: 'Senior', adult: 'Adult' }[car.league];
  return league ? `Car #${car.n} · ${league} league` : `Car #${car.n}`;
}

/**
 * What the page says for each answer. `kind` is 'open' (ask the question), 'cancelled' or a plain note.
 * @param {number} status @param {any} body
 * @returns {{ kind: 'open' | 'cancelled' | 'note', text: string, cars: string[], sub: string }}
 */
export function viewFor(status, body) {
  const note = (text) => ({ kind: /** @type {const} */ ('note'), text, cars: [], sub: '' });
  const reason = body && typeof body.reason === 'string' ? body.reason : '';
  if (status === 0) return note('We couldn’t reach the church’s server. Check your connection and try again.');
  if (status === 429 || reason === 'locked') return note('Too many tries. Wait ten minutes, then open the link again.');
  if (status === 404 || reason === 'not-found') return note('This link does not open a sign-up.');
  if (status !== 200 || !body) return note('That didn’t go through. Try again.');
  const cars = Array.isArray(body.cars) ? body.cars.map(carWords) : [];
  if (body.state === 'open') return { kind: 'open', text: '', cars, sub: '' };
  if (body.state === 'cancelled') {
    const to = Array.isArray(body.to) ? body.to.filter((x) => typeof x === 'string') : [];
    const mailed = body.mailed === 'sent' && to.length;
    return { kind: 'cancelled', text: 'Cancelled', cars, sub: mailed ? `We emailed your family at ${list(to)} and told a leader. Thank you.` : 'We told a leader. Thank you.' };
  }
  if (body.state === 'done') return note('This sign-up was already cancelled. Thank you for letting us know.');
  if (body.state === 'gone') return note('This sign-up was already cancelled.');
  if (body.state === 'over') return note('Family race day has started, so this link no longer works. Please talk to a leader.');
  return note('That didn’t go through. Try again.');
}

/** "a", "a and b", "a, b and c". @param {string[]} l */
function list(l) {
  return l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;
}
