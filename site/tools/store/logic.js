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

/** No answer at all, or the service tripped: the tap may have counted, so it is sent again. @param {{ status: number }} res */
export const lost = (res) => res.status === 0 || res.status >= 500;

/** The waits before a tap with no answer is sent again. */
export const TAP_AGAIN_MS = [800, 2500, 2500];

/**
 * Sends a tap until an answer comes, always with the same one-time number. Only that
 * answer is believed: the child's total is no proof, another helper may have changed it.
 * @template {{ status: number }} R
 * @param {() => Promise<R>} send @param {(ms: number) => Promise<unknown>} wait @param {() => void} checking no answer yet: say so
 * @returns {Promise<{ res: R, unsure: boolean }>} `unsure`: a send went unanswered
 */
export async function sendTap(send, wait, checking) {
  let res = await send();
  const unsure = lost(res);
  for (const ms of TAP_AGAIN_MS) {
    if (!lost(res)) break;
    checking();
    await wait(ms);
    res = await send();
  }
  return { res, unsure };
}

/**
 * The taps no answer ever came to, one a child: the same amount again sends the same
 * one-time number, so it can only count once. Reading the list again ends that (the
 * helper sees the true number then, and the next tap is a new one).
 */
export function openTaps() {
  /** @type {Map<string, { amount: number, key: string }>} */
  const taps = new Map();
  return {
    /** The number to send, and whether an earlier tap already used it. @param {string} id @param {number} amount */
    next(id, amount) {
      const t = taps.get(id);
      return t && t.amount === amount ? { key: t.key, again: true } : { key: tapKey(), again: false };
    },
    /** @param {string} id @param {number} amount @param {string} key */
    unanswered(id, amount, key) { taps.set(id, { amount, key }); },
    /** @param {string} id */
    answered(id) { taps.delete(id); },
    /** Call as a reading starts; call what it returns once the list is in. A tap made in between stays. */
    reading() {
      const before = [...taps];
      return () => { for (const [id, t] of before) if (taps.get(id) === t) taps.delete(id); };
    },
  };
}

/** No answer came. Never "not sent": nobody knows that. @param {number} amount */
export const noAnswerWords = (amount) => `No answer yet. When the internet is back, tap ${amount > 0 ? `Take off ${amount}` : 'Give 1 back'} again. It only counts once.`;

/** The tap before this one had counted after all, so this one changed nothing. @param {number} amount @param {number} left */
export const alreadyWords = (amount, left) => `The last tap did count, so nothing more ${amount > 0 ? 'came off' : 'went back'}. ${leftWords(left)}.`;

/**
 * How many may be taken off now: a whole number from 1 to what is left, or
 * null. @param {unknown} typed @param {number} left
 */
export function amountOk(typed, left) {
  const n = Number(String(typed ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= left ? n : null;
}
