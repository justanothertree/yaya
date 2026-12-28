import { useEffect, useRef, useState } from 'react'
import { focusIsLoose } from '../../ui/dialogContract'

export type Workspace = { name: string; ids: string[] }
export const WORKSPACES_KEY = 'canvas_workspaces_v1'
const loadWorkspaces = (): Workspace[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(WORKSPACES_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((w) => w && typeof w.name === 'string') : []
  } catch {
    return []
  }
}

/**
 * The Windows menu — one list for both halves of "what's on my canvas": every window you
 * COULD add (the site-wide catalog), and, for whichever of those are actually open right now,
 * whether it's front, behind, or minimized. Click a row's title to jump to it (or open it, if
 * it wasn't); the switch on the right adds or fully removes it, independent of that.
 *
 * ⚠️ A HOOK CALLED BY THE CANVAS, NOT STATE INSIDE THE MENU, for the reason useActivityEditor is one:
 * the menu's button sits in the canvas bar, which the canvas rebuilds every render, and what you
 * typed into its filter has to survive the panel closing — exactly as when this lived in
 * CircuitCanvas.tsx. The menu draws it (WindowsMenu.tsx).
 */
export function useWindowsMenu() {
  const [winMenuOpen, setWinMenuOpen] = useState(false)
  const [winMenuAnchor, setWinMenuAnchor] = useState<{ left: number; top: number } | null>(null)
  const [winMenuQuery, setWinMenuQuery] = useState('')
  const [winMenuSpaces, setWinMenuSpaces] = useState<Workspace[]>(loadWorkspaces)
  const winMenuBtnRef = useRef<HTMLButtonElement | null>(null)
  const winMenuPanelRef = useRef<HTMLDivElement | null>(null)
  const winMenuSearchRef = useRef<HTMLInputElement | null>(null)
  /**
   * ⚠️ FOCUS GOES INTO THE FILTER ONCE THE PANEL IS DRAWN, WHICH ON THE FIRST OPEN IS A RENDER
   * LATER. The panel waits for `winMenuAnchor`, and the effect further down sets that — so the
   * focus call that sat in the effect below ran against a filter that did not exist yet, and the
   * first open after the canvas mounts left focus on the button. The panel is portaled to the end
   * of <body>, so Tab from the button did not reach it either. Keyed on whether there IS an anchor
   * and not on the anchor, which is a new object on every scroll and would pull focus back each time.
   */
  const anchored = winMenuAnchor !== null
  useEffect(() => {
    if (winMenuOpen && anchored) winMenuSearchRef.current?.focus()
  }, [winMenuOpen, anchored])
  /** set by the press outside that closes the menu, and spent by that close */
  const closedByPress = useRef(false)
  useEffect(() => {
    if (!winMenuOpen) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (winMenuBtnRef.current?.contains(t)) return
      if (winMenuPanelRef.current && !winMenuPanelRef.current.contains(t)) {
        closedByPress.current = true
        setWinMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWinMenuOpen(false)
    }
    /**
     * ⚠️ AND BACK TO THE BUTTON WHEN A KEY OR THE BUTTON ITSELF CLOSES IT. The panel is gone by
     * then and took the focused filter with it, which leaves focus on <body> — the next Tab
     * started from the top of the page. Only when focus is loose (see focusIsLoose): focus that
     * already moved elsewhere is left where it is. The refs are read when this runs, at the close:
     * the button is the one drawn then, and a canvas that is going away has none.
     *
     * ⚠️ NOT WHEN A PRESS SOMEWHERE ELSE CLOSED IT. That press belongs to whatever was pressed,
     * and the two commonest on the canvas — empty canvas and a window's title bar — cancel their
     * pointerdown, so no mousedown follows to move the focus on. Handed back there, the focus sat
     * on this button with a mouse user none the wiser: the next Space opened the Windows menu
     * again instead of playing the Instrument, which leaves a key alone when its target is a
     * button.
     */
    const handBack = () => {
      const active = document.activeElement
      const stillIn = !!winMenuPanelRef.current?.contains(active)
      if (focusIsLoose(active, document.body, stillIn)) winMenuBtnRef.current?.focus()
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      if (!closedByPress.current) handBack()
      closedByPress.current = false
    }
  }, [winMenuOpen])
  useEffect(() => {
    if (!winMenuOpen) return
    const measure = () => {
      const r = winMenuBtnRef.current?.getBoundingClientRect()
      if (r) setWinMenuAnchor({ left: Math.round(r.left), top: Math.round(r.bottom) })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [winMenuOpen])
  return {
    winMenuOpen,
    setWinMenuOpen,
    winMenuAnchor,
    winMenuQuery,
    setWinMenuQuery,
    winMenuSpaces,
    setWinMenuSpaces,
    winMenuBtnRef,
    winMenuPanelRef,
    winMenuSearchRef,
  }
}

export type WindowsMenuState = ReturnType<typeof useWindowsMenu>
