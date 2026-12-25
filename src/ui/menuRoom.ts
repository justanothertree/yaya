import { useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * Which side of its button a menu opens on, and how tall it may be there.
 *
 * ⚠️ A MENU THAT ALWAYS OPENS UPWARDS IS RIGHT UNTIL THE PAGE IS SCROLLED. Paint's Gallery opened
 * above its button because that row is at the bottom of the screen, and with a height that was a
 * share of the window rather than of the room above the button. Scroll the page and the row is not
 * at the bottom any more: measured with sixteen pictures, the menu's top was 306px above the
 * screen at 360×800 and 76px under the nav at 1280×600, with most of the window free below the
 * button. The pictures up there are the newest ones, and no scroll could reach them, because
 * scrolling the page up moved the button too.
 *
 * Pure, so the rule can be asked about sizes a browser pane will not show.
 */
export type Side = 'above' | 'below'
export type MenuRoom = { side: Side; max: number }

/** a menu is worth reading at this height: three pictures and the edge of a fourth */
export const USABLE = 180

export function menuRoom(o: {
  /** the row the menu hangs from, on the screen */
  rowTop: number
  rowBottom: number
  /** the part of the screen a menu can be seen in: under the nav, above whatever is pinned */
  viewTop: number
  viewBottom: number
  /** how tall the menu would be with all the room in the world */
  want: number
  gap?: number
  /** the side it is already open on */
  now?: Side
}): MenuRoom {
  const gap = o.gap ?? 6
  const room: Record<Side, number> = {
    above: o.rowTop - gap - o.viewTop,
    below: o.viewBottom - o.rowBottom - gap,
  }
  /* ⚠️ AN OPEN MENU STAYS ON ITS SIDE while it can be used there. Otherwise a slow scroll past the
     middle of the screen throws it from one side of the button to the other under somebody's hand */
  const keep = o.now && room[o.now] >= Math.min(o.want, USABLE)
  const side: Side = keep
    ? o.now!
    : room.above >= o.want || room.above >= room.below
      ? 'above'
      : 'below'
  /* a row scrolled off the screen has no room at all, and a menu of no height is not an answer */
  return { side, max: Math.max(Math.floor(room[side]), USABLE / 2) }
}

const px = (name: string) =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0

/** the part of the screen `el` can be seen in: the window less its bars, inside any scrolling box */
function viewOf(el: HTMLElement, pinned?: string): { top: number; bottom: number } {
  /* a room filling the screen covers the nav, the phone's bar and the call dock */
  const full = !!el.closest(':fullscreen, .is-full')
  let top = full ? 0 : px('--nav-h')
  let bottom = window.innerHeight - (full ? 0 : px('--mnav-h') + px('--dock-h'))
  const bar = pinned ? document.querySelector(pinned) : null
  if (bar && getComputedStyle(bar).position === 'fixed')
    bottom = Math.min(bottom, bar.getBoundingClientRect().top)
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (!/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY)) continue
    const r = p.getBoundingClientRect()
    top = Math.max(top, r.top)
    bottom = Math.min(bottom, r.bottom)
  }
  return { top, bottom }
}

/**
 * Keeps an open menu inside the screen. `within` holds the menu; the menu is positioned against its
 * own offsetParent, which is the row it hangs from. The answer is put on the menu itself, as
 * `data-side` and `--menu-room`, for its stylesheet to use.
 *
 * `size` is anything that changes when the menu's contents do. `pinned` is a bar the room itself
 * fixes to the bottom of the screen, when it has one.
 */
export function useMenuRoom(
  open: boolean,
  within: RefObject<HTMLElement | null>,
  menu: string,
  size: unknown,
  pinned?: string,
) {
  const side = useRef<Side | undefined>(undefined)
  useLayoutEffect(() => {
    if (!open) {
      side.current = undefined
      return
    }
    const el = within.current?.querySelector<HTMLElement>(menu)
    const row = el?.offsetParent as HTMLElement | null | undefined
    if (!el || !row) return
    let want = 0
    const measure = () => {
      el.style.removeProperty('--menu-room')
      want = el.offsetHeight
      place()
    }
    const place = () => {
      const r = row.getBoundingClientRect()
      /* in a canvas window the room is drawn smaller than its own pixels */
      const scale = row.offsetWidth ? r.width / row.offsetWidth : 1
      const view = viewOf(row, pinned)
      const got = menuRoom({
        rowTop: r.top,
        rowBottom: r.bottom,
        viewTop: view.top,
        viewBottom: view.bottom,
        want: want * scale,
        gap: 6 * scale,
        now: side.current,
      })
      side.current = got.side
      el.dataset.side = got.side
      el.style.setProperty('--menu-room', `${Math.floor(got.max / scale)}px`)
    }
    measure()
    /* capture, because the box that scrolls may be a canvas window and scroll does not bubble */
    window.addEventListener('scroll', place, { capture: true, passive: true })
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('scroll', place, { capture: true })
      window.removeEventListener('resize', measure)
    }
  }, [open, within, menu, size, pinned])
}
