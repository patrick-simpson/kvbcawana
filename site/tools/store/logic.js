// The store page's pure parts (owner 2026-12-12; worker/src/batch.js, routes.md 10.36).

/** Lower case, no accents, for the search box. @param {unknown} s */
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * The children the search box matches: every word typed must start a word of
 * the child's name or club. Here tonight first (the Worker's order is kept).
 * @param {{ first: string, last: string, club: string }[]} kids @param {string} q
 */
export function matching(kids, q) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return kids;
  return kids.filter((k) => {
    const hay = fold(`${k.first} ${k.last} ${k.club}`).split(/[\s'-]+/);
    return words.every((w) => hay.some((h) => h.startsWith(w)));
  });
}

/** "6 left" / "1 left" / "None left". @param {number} n */
export const leftWords = (n) => (n > 0 ? `${n} left` : 'None left');

/**
 * How many may be taken off now: a whole number from 1 to what is left, or
 * null. @param {unknown} typed @param {number} left
 */
export function amountOk(typed, left) {
  const n = Number(String(typed ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= left ? n : null;
}
