import { useCallback, useEffect, useRef } from 'react'
import type { Section } from './places'

/** long enough to open a menu, find a room in it and press that; short for anything else */
const ON_THE_WAY_MS = 5000

/**
 * Has anybody done anything on this page yet, other than open the room they are waiting for?
 *
 * It is what decides whether a page may load itself again (ErrorBoundary's `mayStartOver`), and
 * the promise there is that a reload never takes anything somebody had open.
 *
 * ⚠️ SO IT ASKS ABOUT HANDS AND NOT ABOUT THINGS. A list of what a reload would cost (a call, the
 * music, a half-written bug report, a picture the device refused to keep) is only as good as the
 * day it was written, and the next thing somebody adds to the site is not on it. Everything on
 * such a list was put there by a press or a key. So: this is the first room of the visit, or the
 * first after the front page; nothing was pressed before the few seconds it took to open it;
 * nothing has been pressed since; and nothing was ever put into a field. Then there is nothing on
 * the page to lose.
 *
 * ⚠️ A FIELD COUNTS HOWEVER FAST IT WAS, which the few seconds do not cover: a bug report, opened
 * and begun and left open while its writer went to look at the Lab, was thrown away by an earlier
 * version of this (caught in a browser, 30 Dec 2026).
 *
 * ⚠️ `pointerup` AND NOT `pointerdown`: a finger that scrolls the page ends in `pointercancel`, so
 * reading down the front page and then opening a room is still just arriving.
 *
 * ⚠️ AND `click` AS WELL, because a press made through a screen reader may be only that: Firefox
 * sends no pointer with it (site/press.ts, `isByName`). Without it a loop started that way counted
 * as nothing done, and was reloaded away (found in review, 30 Dec 2026). The click that opens a
 * room comes before the room does, so it is still part of arriving.
 */
export function useJustArrived(room: Section): () => boolean {
  const visit = useRef({
    first: Infinity,
    last: -Infinity,
    asked: 0,
    wrote: false,
    room,
    rooms: new Set<Section>(),
  })

  useEffect(() => {
    const v = visit.current
    v.asked = performance.now()
    v.room = room
    v.rooms.add(room)
  }, [room])

  useEffect(() => {
    const v = visit.current
    const press = () => {
      v.last = performance.now()
      v.first = Math.min(v.first, v.last)
    }
    const write = () => {
      v.wrote = true
    }
    /* capture, so that nothing that keeps a press to itself keeps it from this */
    window.addEventListener('pointerup', press, true)
    window.addEventListener('click', press, true)
    window.addEventListener('keydown', press, true)
    window.addEventListener('input', write, true)
    return () => {
      window.removeEventListener('pointerup', press, true)
      window.removeEventListener('click', press, true)
      window.removeEventListener('keydown', press, true)
      window.removeEventListener('input', write, true)
    }
  }, [])

  return useCallback(() => {
    const v = visit.current
    return (
      !v.wrote &&
      v.last <= v.asked &&
      v.asked - v.first < ON_THE_WAY_MS &&
      [...v.rooms].every((r) => r === 'home' || r === v.room)
    )
  }, [])
}
