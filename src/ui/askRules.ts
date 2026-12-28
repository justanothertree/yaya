/**
 * The small decisions a question makes (ui/ask.tsx), as plain functions.
 *
 * Each of these is a rule with an edge that is easy to get wrong inside a handler and easy to ask
 * about out here — askRules.test.ts asks. The dialog keeps the wiring.
 */

/**
 * What a typed answer is worth: the words, `''` where an empty answer means something, or null
 * where it means nobody answered.
 *
 * ⚠️ `''` AND null ARE NOT THE SAME ANSWER. Clearing a layer's name is a thing somebody can want —
 * it goes back to being "Layer 2" — and Cancel is not wanting anything. Read as one, either the
 * name can never be cleared, or pressing Cancel clears it.
 */
export function answerText(raw: string, mayBeEmpty: boolean): string | null {
  const words = raw.trim()
  return words || (mayBeEmpty ? '' : null)
}

/**
 * How long the answer may be.
 *
 * ⚠️ NEVER SHORTER THAN THE ONE IT IS OFFERED. The browser's own prompt had no limit, so a picture
 * can already be called something longer than a new name may be, and cutting it here would mean
 * keeping an edit under a name that is not the picture's — which makes a second picture.
 */
export function fieldMax(max: number | undefined, value: string): number | undefined {
  return max === undefined ? undefined : Math.max(max, value.length)
}

/**
 * Is a press on the dimmed page behind the question a "no"?
 *
 * ⚠️ ONLY WHEN IT BEGAN AND ENDED OUT THERE. Dragging across the words in the name field to select
 * them, and letting go past the edge of the box, sends the browser's click to the page behind —
 * the nearest thing that holds both ends of the press — and one that closed on it threw away the
 * name somebody was in the middle of changing.
 */
export function scrimMeansNo(downOnScrim: boolean, upOnScrim: boolean): boolean {
  return downOnScrim && upOnScrim
}

/**
 * What the box does with a key pressed inside it.
 *
 * - `swallow`: nothing at all may happen. ⚠️ A HELD ENTER, which is very often the key that
 *   opened the question: it is still down when the box takes the focus, and its repeat would save
 *   under the offered name, or press a button, before anybody has read the question.
 * - `pass`: Escape and Tab, which the dialog contract listens for on the window.
 * - `keep`: everything else does its own job in the box and is heard by nobody outside it. App
 *   walks between rooms on the arrow keys, and Paint deletes on Delete and undoes on Ctrl+Z — all
 *   from the window, and none of them know a question is open.
 */
export function askKey(e: { key: string; repeat: boolean }): 'swallow' | 'keep' | 'pass' {
  if (e.key === 'Enter' && e.repeat) return 'swallow'
  return e.key === 'Escape' || e.key === 'Tab' ? 'pass' : 'keep'
}
