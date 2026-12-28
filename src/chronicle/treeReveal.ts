import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'

/**
 * Bringing a branch's panel to the person who opened it.
 *
 * ⚠️ THE PANEL IS DRAWN UNDER THE LIST, SO A LONG LIST PUT IT OFF THE SCREEN. With 100 branches a
 * tap on one opened a panel two screens down on a phone and one and a half on a desktop, and what
 * the person saw was a list that did nothing (OPEN-DECISIONS §48a has the figures). Nothing said
 * so: every test mounts the room without a layout, where nothing is ever off screen.
 *
 * ⚠️ THE KEYBOARD GOES WITH THE SCREEN, OR STAYS WITH IT. If the branch that was pressed is still in
 * view, the keyboard stays on it and the next branch is one arrow away. If showing the panel took
 * it off the screen, the keyboard goes to the panel's heading: left behind, the ring would be
 * somewhere nobody could see, and the next arrow would throw the page back up the list.
 *
 * ⚠️ AND IT IS A JUMP, NOT A GLIDE. Several screens of names going past is a wait with nothing to
 * read in it, and the second measurement below needs the first scroll to have finished.
 */

/** from here down the page, in pixels from the top of the window */
export type Span = { top: number; bottom: number }

/**
 * How much of the screen a panel has to fill to count as there, and how much it is given when it is
 * not: in both, all of itself if it is shorter.
 *
 * ⚠️ TWO NUMBERS, SO THAT NOTHING HANGS ON A PIXEL. With one, a panel brought up to exactly the line
 * was over it after the page moved by eight pixels, and the second press that should have let the
 * branch go moved the page back by eight instead (Firefox, 25 Dec 2026).
 */
export const SHOWN = 0.25
export const GIVEN = 0.45

const tall = (panel: Span, view: Span, share: number) =>
  Math.min(panel.bottom - panel.top, (view.bottom - view.top) * share)

/** the panel starts on the screen, and enough of it is there to see which branch it is */
export function isShown(panel: Span, view: Span): boolean {
  /* a pixel of slack: scroll positions are whole pixels and layout is not */
  return panel.top >= view.top - 1 && panel.top + tall(panel, view, SHOWN) <= view.bottom + 1
}

/** how far to scroll to show it: the least that does when it is below, its own top when it is above */
export function scrollToShow(panel: Span, view: Span): number {
  if (isShown(panel, view)) return 0
  if (panel.top < view.top) return panel.top - view.top
  return panel.top + tall(panel, view, GIVEN) - view.bottom
}

/** where a branch was opened from: its line in the list, its limb, or something inside a panel */
export type From = 'list' | 'picture' | 'panel'

const PANEL = '.tree-inspector'
const PICTURE = '.tree-picture'
/** the line in the list for what is open: a branch's, or the Root Bed's */
const LINE = '[role="treeitem"][aria-selected="true"] > .tree-item, .tree-bed.is-on'

const spanOf = (el: Element): Span => el.getBoundingClientRect()
/** the part of the window nothing is pinned over, which the panel's own scroll margins say (CSS) */
const viewOf = (panel: Element): Span => {
  const css = getComputedStyle(panel)
  return {
    top: parseFloat(css.scrollMarginTop) || 0,
    bottom: window.innerHeight - (parseFloat(css.scrollMarginBottom) || 0),
  }
}
const scroll = (by: number) => window.scrollBy({ top: by, behavior: 'instant' })

/**
 * `reveal(from)` after opening something; `shown()` before a second press lets it go, because a
 * press on a branch whose panel is off the screen is asking for the panel; `back(from)` to where it
 * was opened. `room` is the element around the picture, the list and the panel.
 */
export function useTreeReveal(room: RefObject<HTMLElement | null>) {
  const [asked, setAsked] = useState<{ from: From } | null>(null)
  const done = useRef<{ from: From } | null>(null)

  /* before the browser paints, so the page is never seen in between. Compared with the last one
     rather than run once, for StrictMode's second mount (CLAUDE.md §2) */
  useLayoutEffect(() => {
    if (!asked || asked === done.current) return
    done.current = asked
    const panel = room.current?.querySelector<HTMLElement>(PANEL)
    if (!panel) return
    /* beside the outline the panel scrolls by itself, and may be part way down the last branch */
    panel.scrollTop = 0
    const view = viewOf(panel)
    const by = scrollToShow(spanOf(panel), view)
    const from =
      asked.from === 'panel'
        ? null
        : room.current?.querySelector(asked.from === 'list' ? LINE : PICTURE)
    if (by) scroll(by)
    const left = !from || spanOf(from).top < view.top - 1
    /* it has gone anyway, so give the panel the whole screen rather than the least of it */
    if (by && left) scroll(spanOf(panel).top - view.top)
    if (left) focusOn(panel.querySelector<HTMLElement>('h3'))
  }, [asked, room])

  const reveal = useCallback((from: From) => setAsked({ from }), [])
  const shown = useCallback(() => {
    const panel = room.current?.querySelector(PANEL)
    return !panel || isShown(spanOf(panel), viewOf(panel))
  }, [room])
  const back = useCallback(
    (from: From) => {
      const line = room.current?.querySelector<HTMLElement>(LINE)
      /* closed inside another branch, or left out by a search: the list itself, then */
      const to = line ?? room.current?.querySelector<HTMLElement>('.tree-branches h3')
      focusOn(line?.closest<HTMLElement>('[role="treeitem"]') ?? to)
      const picture = from === 'picture' ? room.current?.querySelector(PICTURE) : null
      if (picture) picture.scrollIntoView({ block: 'start', behavior: 'instant' })
      else to?.scrollIntoView({ block: 'center', behavior: 'instant' })
    },
    [room],
  )
  return { reveal, shown, back }
}

function focusOn(el: HTMLElement | null | undefined) {
  if (!el) return
  /* a heading takes focus only when told it can; -1 keeps it out of the Tab order */
  if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) el.tabIndex = -1
  el.focus({ preventScroll: true })
}
