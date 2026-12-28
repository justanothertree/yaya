import { surfaceOf } from './toyKeys'

/**
 * Which row of a toy to put at the top of the screen, when a link brings you to it, or on a phone a
 * pick from the buttons.
 *
 * Its own first line, wherever what you play on then fits below. On a short window it does not
 * always: at 1280×800 Lander's stage was cut off by 66 px, and the bottom of it is the ground you
 * are landing on (25 Dec 2026). There, as few rows are passed over as it takes to fit all of it, and
 * the controls right under it if they fit as well.
 *
 * ⚠️ BUT NEVER THE ROW THE LINK WAS FOR. A challenge from a friend is a bar above the board with
 * Accept and Decline in it, and a run to beat is a banner: passed over, the page rested on a board
 * nobody could play, with nothing on the screen to say why. Better the bottom of the board cut. The
 * button that starts the toy stays too, wherever all of what you play on still fits with it.
 */

/** a match's bar, or what a link brought with it: said first, and answered before anything else */
const FIRST = '.match-bar, .beat-banner'
/** the one thing to press before you can play. The site's plain `.btn` is the main one of its row */
const START = '.btn:not(.btn-ghost, [aria-pressed])'
/** the looks, the records and the words that every toy ends with, for once you have played */
const AFTER = '.fw-panel, .lab-hint'

export type Row = { top: number; bottom: number }
export type Need = {
  /** where what you play on ends */
  played: number
  /** and the controls right under it */
  under: number
  /** the first row that may not be passed over: the last of `rows`, or one before it */
  first: number
  /** and the one with the button that starts it */
  start: number
}

/** `rows` from the toy's line down to the first one it is played on */
export function firstThatFits(rows: readonly Row[], need: Need, room: number): number {
  const from = (end: number, last: number) =>
    rows.findIndex((r, i) => i <= last && end - r.top <= room)
  if (from(need.played, 0) === 0) return 0
  const start = Math.min(need.start, need.first)
  for (const i of [
    from(need.under, start),
    from(need.played, start),
    from(need.played, need.first),
  ])
    if (i >= 0) return i
  return need.first
}

/** the row to bring: `line` is the toy's line, `toy` the box round the toy */
export function topRow(line: HTMLElement, toy: Element | null): HTMLElement {
  const room = toy?.firstElementChild
  if (!toy || !room) return line
  const stage = toy.querySelector('.lab-stage')
  // a toy that is only a stage is its own one row
  const all = [...(room === stage ? toy : room).children].filter((r) => r.checkVisibility())
  const end = all.findIndex((r) => r.matches(AFTER))
  const rows = (end < 0 ? all : all.slice(0, end)) as HTMLElement[]
  if (!rows.length) return line
  /* what it is played on is its stage. Without one, its tallest row, the board or the table, and the
     row its keys go to where that is another one: a hand of cards. ⚠️ NOT THE TALLEST WHERE THERE IS
     A STAGE: the Morph's pads are taller than its stage and four rows under it, so nothing could show
     both, and a link passed over the toy's name for nothing (1280×800, 28 Dec 2026) */
  const boxes = rows.map((r) => r.getBoundingClientRect())
  const staged = rows.findIndex((r) => r.contains(stage))
  const played =
    staged >= 0
      ? [staged]
      : [
          boxes.reduce((a, b, i) => (b.height > boxes[a].height ? i : a), 0),
          rows.findIndex((r) => r.contains(surfaceOf(toy))),
        ].filter((i) => i >= 0)
  const last = Math.max(...played)
  const upTo = [line, ...rows.slice(0, Math.min(...played) + 1)]
  const holding = (s: string) => {
    const i = upTo.findIndex((r) => r.matches(s) || r.querySelector(s))
    return i < 0 ? upTo.length - 1 : i
  }
  const under = rows.reduce((a, r, i) => (i > last && r.querySelector('button') ? i : a), last)
  const css = getComputedStyle(document.documentElement)
  const covered =
    (parseFloat(css.scrollPaddingTop) || 0) + (parseFloat(css.scrollPaddingBottom) || 0)
  return upTo[
    firstThatFits(
      upTo.map((r) => r.getBoundingClientRect()),
      {
        played: boxes[last].bottom,
        under: boxes[under].bottom,
        first: holding(FIRST),
        start: holding(START),
      },
      window.innerHeight - covered,
    )
  ]
}
