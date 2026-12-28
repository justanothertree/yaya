/**
 * Is any of this box where somebody could be looking at it?
 *
 * ⚠️ "ON SCREEN" IS NOT ENOUGH FOR A THING INSIDE A BOX THAT SCROLLS ON ITS OWN. The minion
 * guide is capped and scrolls inside itself, so its top strip can be scrolled out from under the
 * guide's own edge while still sitting comfortably inside the window — and a test against the
 * viewport alone says it is in view. `clip` is that inner box: the answer is the overlap of the
 * window AND the box doing the clipping.
 *
 * ⚠️ A PURE ANSWER, ASKED ON A TIMER, RATHER THAN AN IntersectionObserver. HomeSnake.tsx records
 * why: in an embedded view the observer "reported nothing at all", and a pause whose only resume
 * signal never speaks is a hang that looks exactly like a broken tile. A sum over three
 * rectangles cannot go quiet. Whatever stopped because this said false starts again the next
 * time it says true.
 *
 * Client pixels throughout, which is what getBoundingClientRect answers in.
 */
export type Span = { top: number; bottom: number }

export function inView(box: Span & { width: number }, viewH: number, clip?: Span | null): boolean {
  const top = Math.max(0, clip?.top ?? 0)
  const bottom = Math.min(viewH, clip?.bottom ?? viewH)
  /* ⚠️ no width is a collapsed pane or a squeezed-out column: it still has a top and a bottom
     somewhere on the page, and nothing in it can be seen */
  return box.width > 0 && box.bottom > top && box.top < bottom
}
