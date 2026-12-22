// Where everything of a game bracket sits on the projector's 16:9 frame (owner 2026-12-02,
// "live game brackets"). Pure: the BracketView draws what this says, and a later animation
// pass can read the same boxes and lines to fly things between them.
//
// Units are the projector's own: the frame is 100 wide and 56.25 tall (1u = 1% of its width,
// the `--u` of index.css). Round r's match i is centred between its two feeders (round r-1,
// matches 2i and 2i+1), so the tree is the usual bracket, first round at the left, the final
// at the right, and the optional third-place match under the final.

export const BRACKET_FRAME = Object.freeze({ w: 100, h: 56.25 });
/** The tree's area inside the frame (the header sits above it, the foot below). */
export const BRACKET_AREA = Object.freeze({ x: 3, y: 13, w: 94, h: 36 });
/** THIRD PLACE's top edge above its box: a 2.4u line (index.css .pj-br__round) and the 1u ring on the match being played. */
export const THIRD_HEAD_RISE = 3.9;

/**
 * @param {{ roundCount: number, rounds: {round: number, label: string, matches: {id: string}[]}[], thirdMatch: {id: string}|null }} view bracketView's answer
 * @returns {{
 *   boxes: Record<string, {id: string, round: number, index: number, x: number, y: number, w: number, h: number, cx: number, cy: number, third: boolean}>,
 *   lines: {id: string, from: string, to: string, d: string, pts: number[][]}[],
 *   heads: {round: number, label: string, x: number, y: number}[],
 *   thirdHead: null | {x: number, y: number},
 *   size: {w: number, h: number, gap: number},
 * }}
 */
export function bracketLayout(view) {
  const R = view.roundCount;
  const first = view.rounds[0].matches.length;
  const w = R === 1 ? 40 : R === 2 ? 30 : 25;
  const gap = R === 1 ? 0 : R === 2 ? 14 : 9.5;
  const h = R === 1 ? 17 : R === 2 ? 13 : first >= 4 ? 7.6 : 12;
  const total = R * w + (R - 1) * gap;
  const x0 = BRACKET_AREA.x + (BRACKET_AREA.w - total) / 2;
  const slot = BRACKET_AREA.h / first;
  /** @type {Record<string, any>} */
  const boxes = {};
  for (const round of view.rounds) {
    for (const [i, m] of round.matches.entries()) {
      const x = x0 + round.round * (w + gap);
      const cy = BRACKET_AREA.y + slot * 2 ** round.round * (i + 0.5);
      boxes[m.id] = { id: m.id, round: round.round, index: i, x, y: cy - h / 2, w, h, cx: x + w / 2, cy, third: false };
    }
  }
  let thirdHead = null;
  if (view.thirdMatch) {
    const th = Math.min(h, 9);
    const fin = boxes[view.rounds[R - 1].matches[0].id];
    const y = BRACKET_FRAME.h - 3.2 - th;
    boxes[view.thirdMatch.id] = { id: view.thirdMatch.id, round: R - 1, index: 1, x: fin.x, y, w, h: th, cx: fin.x + w / 2, cy: y + th / 2, third: true };
    // Its label is placed by its top edge: above the box and the ring round it (1u), clear of the
    // final's ring. At 1.2 the first team's plate covered all but the tops of the letters.
    thirdHead = { x: fin.x + w / 2, y: y - THIRD_HEAD_RISE };
  }
  /** @type {{id: string, from: string, to: string, d: string, pts: number[][]}[]} */
  const lines = [];
  for (const round of view.rounds.slice(0, -1)) {
    for (const [i, m] of round.matches.entries()) {
      const a = boxes[m.id];
      const b = boxes[view.rounds[round.round + 1].matches[i >> 1].id];
      const mid = a.x + a.w + gap / 2;
      // `pts`: the same line as corner points (a light can race along them).
      lines.push({ id: m.id, from: m.id, to: b.id, d: `M ${a.x + a.w} ${a.cy} H ${mid} V ${b.cy} H ${b.x}`, pts: [[a.x + a.w, a.cy], [mid, a.cy], [mid, b.cy], [b.x, b.cy]] });
    }
  }
  const heads = view.rounds.map((r) => ({ round: r.round, label: r.label, x: x0 + r.round * (w + gap) + w / 2, y: BRACKET_AREA.y - 3.4 }));
  return { boxes, lines, heads, thirdHead, size: { w, h, gap } };
}
