import type { Stroke } from './strokes'

/**
 * Which layer a question was about, so the answer can be checked against it.
 *
 * ⚠️ A LAYER IS A NUMBER, AND THE NUMBER CAN COME TO MEAN ANOTHER LAYER while the question is up.
 * The question no longer freezes the page: a friend drawing on the same picture can move, merge or
 * delete a layer in the time it takes to read "Delete wing and the 40 strokes on it?", and a yes
 * acted on by number then deletes whatever has slid into the slot.
 *
 * Both take the layer's name and strokes, before the question and after it. Equal means the same.
 */

/** what a stroke is called, or where it starts for one from a file, which was never named */
const who = (s: Stroke | undefined) => (s ? (s.id ?? s.p.slice(0, 4).join()) : '')

const on = (strokes: readonly Stroke[], i: number) => strokes.filter((s) => (s.l ?? 0) === i)

/**
 * The layer AND how much is on it — for a question that says how much, which a friend's stroke
 * landing on that layer has just made untrue.
 */
export function layerMark(strokes: readonly Stroke[], names: readonly string[], i: number): string {
  const mine = on(strokes, i)
  return JSON.stringify([names[i] ?? '', mine.length, who(mine[0]), who(mine.at(-1))])
}

/**
 * Only which layer it is, for a question that does not count anything. ⚠️ A friend drawing on the
 * layer you are naming is ordinary — with everybody on Layer 1 it is every few seconds — and a
 * rename that gave up each time a stroke landed would never get through.
 */
export function layerSelf(strokes: readonly Stroke[], names: readonly string[], i: number): string {
  return JSON.stringify([names[i] ?? '', who(on(strokes, i)[0])])
}
