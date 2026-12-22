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

/** A tap's one-time number: the Worker takes the same one only once, however often it is sent. */
export function tapKey() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** What a tap did, in words. @param {number} amount @param {number} left */
export const tookWords = (amount, left) => `${amount > 0 ? `Took off ${amount}` : `Gave ${-amount} back`}. ${leftWords(left)}.`;

/**
 * No answer came to a tap, and the child's number was read again (`now`, or null
 * when that did not answer either). Never "not sent": nobody knows that. The next
 * tap for the same amount sends the same one-time number, so it can only count once.
 * @param {number} amount @param {number} before what was spent before the tap
 * @param {{ spent: number, left: number }|null} now
 * @returns {{ settled: boolean, good: boolean, words: string }}
 */
export function afterLost(amount, before, now) {
  const again = amount > 0 ? `Take off ${amount}` : 'Give 1 back';
  if (!now) return { settled: false, good: false, words: `No answer yet. When the internet is back, tap ${again} again. It only counts once.` };
  if (now.spent === before + amount) return { settled: true, good: true, words: tookWords(amount, now.left) };
  return { settled: false, good: false, words: `That did not go through. ${leftWords(now.left)}. Tap ${again} to try again.` };
}

/**
 * How many may be taken off now: a whole number from 1 to what is left, or
 * null. @param {unknown} typed @param {number} left
 */
export function amountOk(typed, left) {
  const n = Number(String(typed ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= left ? n : null;
}
