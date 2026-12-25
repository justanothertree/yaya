import { useEffect, useRef, type KeyboardEvent as ReactKey, type RefObject } from 'react'
import { isTypingTarget } from '../nav/typing'
import { askedFor } from './arrival'
import { hashParam } from './links'

/**
 * Whose the arrow keys are in the Lab: the toy's, wherever the focus happens to be.
 *
 * ⚠️ ← AND → WALK BETWEEN THE SITE'S ROOMS unless something has answered them (App.tsx), and a toy
 * answers only while its own playing surface has the focus. It very often does not: a link opens
 * with nothing focused, and a press on one of the toy's buttons leaves the focus on the button.
 * Lander was the one found first (25 Dec 2026). Launch goes away when it is pressed, the focus moved
 * on to "Copy a link", and the first → of the flight opened the account page. Every toy that plays
 * with the arrows lost them to the site the same way.
 *
 * So one rule in one place, rather than a listener in each of them:
 *
 * - pressed on anything in the Lab, ← and → never walk the site. If nothing under the focus answers
 *   one, it is handed to what the toy is played on, and if the toy takes it the focus goes there;
 * - with nothing focused, the same, once the toy is yours: its address was asked for, something in
 *   the Lab has been pressed, or you have scrolled to it. Until then they walk on, so somebody going
 *   from room to room by arrow passes the Lab at the top of a page they have not touched;
 * - and never while a canvas window is open, where a press on nothing may be the game's in there
 *   (a pet being walked about its playground hears its keys that way).
 *
 * What a toy is played on is its first `tabindex="0"`: the stage's box, or the one square of a board
 * that Tab stops on. A toy that has no such thing says where its keys go with `data-keys`.
 */

/** the keys that leave the page when nobody answers them */
const WALKS = new Set(['ArrowLeft', 'ArrowRight'])
/** what a Space presses */
const PRESSED = 'button, a, summary'

const off = (el: Element) => (el as HTMLButtonElement).disabled === true

/** what the toy is played on, or null. One that is switched off (a board on the other player's turn)
 *  only when there is no other */
export function surfaceOf(toy: ParentNode): HTMLElement | null {
  const all = (s: string) =>
    [...toy.querySelectorAll<HTMLElement>(s)].filter((el) => el.checkVisibility())
  const stops = all('[tabindex="0"]')
  return all('[data-keys]')[0] ?? stops.find((el) => !off(el)) ?? stops[0] ?? null
}

/** the other keys a surface asks for by name: Lander's ↑ and Space, which would scroll the page */
const asks = (el: Element, key: string) =>
  (el.getAttribute('aria-keyshortcuts') ?? '')
    .toLowerCase()
    .split(/\s+/)
    .includes(key === ' ' ? 'space' : key.toLowerCase())

/** whether enough of an element is on the screen to play it: half of it, or half the window */
function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect()
  const seen = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)
  return seen > 0 && seen >= Math.min(r.height, window.innerHeight) / 2
}

const STAY_PUT: FocusOptions = { preventScroll: true }

/**
 * Give a key to what the toy is played on as if it had had the focus, and leave the focus there so
 * the next one, and the letting go of this one, arrive by themselves. True if the toy took it.
 */
export function handOn(e: KeyboardEvent, toy: Element): boolean {
  const on = surfaceOf(toy)
  if (!on || on === e.target) return false
  if (!WALKS.has(e.key)) {
    /* a key that would only scroll: just for a surface that asks for it and can be seen, never a
       key held down from further up the page, and never the Space that presses a button */
    if (e.repeat || !asks(on, e.key) || !onScreen(on)) return false
    if (e.key === ' ' && (e.target as Element).closest(PRESSED)) return false
  }
  /* ⚠️ THE FOCUS FIRST, THEN THE KEY. A toy lets go of its keys when the focus leaves the thing that
     held them, so moving it afterwards let go of the one just given: the first ↑ after a press on
     Lander's Thrust fired nothing. */
  const had = document.activeElement
  on.focus(STAY_PUT)
  const again = new KeyboardEvent('keydown', {
    key: e.key,
    code: e.code,
    location: e.location,
    shiftKey: e.shiftKey,
    repeat: e.repeat,
    bubbles: true,
    cancelable: true,
  })
  on.dispatchEvent(again)
  if (!again.defaultPrevented) {
    // no use to it: the focus goes back where it was
    if (document.activeElement === on && had !== on) {
      if (had && had !== document.body) (had as HTMLElement).focus(STAY_PUT)
      else on.blur()
    }
    return false
  }
  e.preventDefault()
  // and no further: Stackfall listens on the window too, and would have the one press twice
  e.stopImmediatePropagation()
  // a board moves the focus itself, to the next square, and that brings the square into view
  if (document.activeElement === on && !onScreen(on)) on.scrollIntoView({ block: 'nearest' })
  return true
}

/** a press that may be the toy's: not already answered, not a shortcut, not somebody typing, and not
 *  behind a dialog */
const open = (e: KeyboardEvent) =>
  !e.defaultPrevented &&
  !e.altKey &&
  !e.ctrlKey &&
  !e.metaKey &&
  !isTypingTarget(e.target as HTMLElement | null) &&
  !document.querySelector('[aria-modal="true"]')

/** The rule above, for the Lab's root and the box round its toy. What it returns goes on the root. */
export function useToyKeys(lab: RefObject<HTMLElement | null>, toy: RefObject<HTMLElement | null>) {
  /* an address that names a toy as the Lab opens is a link, or a place you came back to: the Lab
     writes the toy into a plain #lab only afterwards */
  const yours = useRef(hashParam('demo') !== null)

  /* ⚠️ IN THE CAPTURE PHASE, as Stackfall's own listener is: App's was on the window first, so in the
     bubble phase it has already walked. Only for a press on nothing, the page itself, since a
     control has to have its chance before anybody else is asked (`onKeyDown` below). */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target
      if (!toy.current || !lab.current || !(at instanceof Element) || !at.contains(lab.current))
        return
      if (!open(e) || document.querySelector('.cz-body')) return
      if (!yours.current) {
        const on = window.scrollY > 0 && surfaceOf(toy.current)
        if (!on || !onScreen(on)) return
      }
      if (handOn(e, toy.current)) yours.current = true
      // not past here, though the Lab's other listeners on the window are to hear it
      else if (yours.current && WALKS.has(e.key)) e.stopPropagation()
    }
    // a link followed while the Lab is open, which is not the Lab writing its own toy in
    const onHash = () => void (yours.current ||= askedFor() !== null)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('hashchange', onHash)
    }
  }, [lab, toy])

  return {
    onPointerDownCapture: () => void (yours.current = true),
    // Tab is on its way through, to the Lab or past it
    onKeyDownCapture: (e: ReactKey) => void (yours.current ||= e.key !== 'Tab'),
    onKeyDown: (e: ReactKey) => {
      const key = e.nativeEvent
      const at = key.target as Element
      // React brings a dialog's keys up here too, though it is drawn elsewhere on the page
      if (!toy.current || !lab.current?.contains(at) || !open(key)) return
      const walks = WALKS.has(key.key)
      /* on one of the Lab's own buttons, only what would leave the page: ↑ on a button up there is
         somebody scrolling */
      const theirs = !toy.current.contains(at) && at.closest(PRESSED) !== null
      if ((walks || !theirs) && handOn(key, toy.current)) return
      if (walks) e.stopPropagation()
    },
  }
}
