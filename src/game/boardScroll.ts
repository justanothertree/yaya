/**
 * Where the page should be when the board takes the keyboard.
 *
 * Pure, so it can be asked without a window: the caller measures, this decides.
 *
 * ⚠️ THE BROWSER USED TO DECIDE, AND IT DOES NOT KNOW ABOUT THE NAV. A bare `canvas.focus()`
 * scrolls the board into view by its nearest edge, and in a window too short for the board that
 * is the bottom one. Gemini reported it on 22 Dec 2026; measured 24 Dec 2026 at 1280×620, Space
 * on the toolbar's Play took the page from 0 to 245, which is the board's bottom (257 + 608)
 * brought to the window's (620), and left the status row at y −36 and the board's top at y 12
 * under a 59px nav. The scroll that used to live in manager.tsx could not have done it: in solo
 * it returned before scrolling, there being no previews card to scroll to. The game now focuses
 * with `preventScroll` and asks here instead.
 *
 * The rule:
 * - the status row is never left under the nav;
 * - if the row and the whole board are already on screen, the page does not move;
 * - if they fit, it moves just far enough to show both;
 * - if they do not fit, the top wins: the row goes right under the nav and the board's bottom
 *   is cut, never its top.
 */

/** Room left between the nav and the status row when there is room to spare. */
export const NAV_GAP = 8
/** How much of the versus previews card to show above the bottom edge, as it always was. */
export const PREVIEWS_PEEK = 150

export interface BoardView {
  /** how far the page is scrolled now */
  scrollY: number
  /** the window's height */
  viewportH: number
  /** height of the fixed nav over the top of the window */
  navH: number
  /** height of anything fixed over the bottom of the window (a phone's bar); 0 without one */
  bottomH?: number
  /** top of the status row in the window, or of the board when there is no row */
  statusTop: number
  /** top of the board in the window */
  boardTop: number
  /** the board's height; 0 while it is hidden */
  boardH: number
  /** top of the versus previews card in the window, when the card is on the page */
  previewsTop?: number | null
}

/**
 * The `top` to scroll to, or null to leave the page where it is.
 *
 * Positions are the window's own (what `getBoundingClientRect` gives), so everything is worked
 * out as how far DOWN the page would have to move from here.
 */
export function boardScrollTarget(v: BoardView): number | null {
  /* a hidden board (you are watching somebody else's) measures as nothing at the page's corner */
  if (!(v.boardH > 0)) return null
  const floor = v.viewportH - (v.bottomH ?? 0)
  const boardBottom = v.boardTop + v.boardH
  /* room left over once the row and the board are both on screen; negative when they cannot be */
  const spare = floor - v.navH - (boardBottom - v.statusTop)
  const gap = Math.min(Math.max(spare, 0), NAV_GAP)
  /* further down than this and the row is under the nav */
  const hardMost = v.statusTop - v.navH
  /* as far down as it is ever taken on purpose */
  const most = hardMost - gap
  /* less than this and the board's bottom is cut */
  const forBoard = boardBottom - floor
  const forPreviews = v.previewsTop == null ? -Infinity : v.previewsTop - (floor - PREVIEWS_PEEK)
  /* the top wins: what the bottom wants is only given as far as the row allows */
  const least = Math.min(Math.max(forBoard, forPreviews), most)

  let down = 0
  if (hardMost < 0) down = most
  else if (least > 0) down = least

  const target = Math.max(0, v.scrollY + down)
  /* under a pixel is a rect's rounding, not somewhere to go */
  return Math.abs(target - v.scrollY) < 1 ? null : target
}

/** A length read off a custom property (`' 59px'`), or the fallback when it is not one. */
export function pxOr(value: string | null | undefined, fallback: number): number {
  const n = parseFloat(value ?? '')
  return Number.isFinite(n) && n >= 0 ? n : fallback
}
